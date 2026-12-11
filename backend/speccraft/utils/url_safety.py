"""SSRF-safe public URL validation and bounded fetching for OpenAPI imports."""

from __future__ import annotations

import ipaddress
import socket
from typing import Optional, Tuple
from urllib.parse import urljoin, urlparse, urlunparse

import httpx


class SSRFError(ValueError):
    """Raised when a URL fails public-network SSRF safety checks."""


_BLOCKED_HOST_SUFFIXES = (".local", ".internal", ".localhost", ".arpa")
_CGNAT_NET = ipaddress.ip_network("100.64.0.0/10")


def _check_ip_public(ip_str: str) -> None:
    try:
        addr = ipaddress.ip_address(ip_str)
    except ValueError as err:
        raise SSRFError(f"Invalid IP address '{ip_str}'.") from err

    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped:
        addr = addr.ipv4_mapped

    if (
        addr.is_private
        or addr.is_loopback
        or addr.is_link_local
        or addr.is_multicast
        or addr.is_reserved
        or addr.is_unspecified
        or (isinstance(addr, ipaddress.IPv4Address) and addr in _CGNAT_NET)
    ):
        raise SSRFError(f"Destination IP '{addr}' is not a public routable address.")


def validate_public_http_url(raw_url: str) -> Tuple[str, str, int, str]:
    """Validate URL syntax, scheme, port, credentials, and resolved public IPs.

    Returns:
        (normalized_url, hostname, port, pinned_ip)
    """
    text = str(raw_url or "").strip()
    if not text:
        raise SSRFError("Enter a public OpenAPI specification URL.")

    parsed = urlparse(text)
    scheme = (parsed.scheme or "").lower()
    if scheme not in {"http", "https"}:
        raise SSRFError("Only http:// and https:// URLs are allowed.")
    if parsed.username or parsed.password:
        raise SSRFError("URLs containing credentials are not allowed.")

    hostname = (parsed.hostname or "").strip().lower().rstrip(".")
    if not hostname:
        raise SSRFError("URL must include a valid hostname.")
    if hostname == "localhost" or any(hostname.endswith(sfx) for sfx in _BLOCKED_HOST_SUFFIXES):
        raise SSRFError("Local or internal hostnames are not allowed.")

    port = parsed.port
    if port is None:
        port = 443 if scheme == "https" else 80
    elif (scheme == "https" and port != 443) or (scheme == "http" and port != 80):
        raise SSRFError("Only standard HTTP (80) and HTTPS (443) ports are allowed.")

    # Direct IP literal check before DNS resolution.
    try:
        ipaddress.ip_address(hostname)
        _check_ip_public(hostname)
        pinned_ip = hostname
    except ValueError:
        try:
            infos = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
        except OSError as err:
            raise SSRFError(f"Could not resolve hostname '{hostname}': {err}") from err
        ips = [info[4][0] for info in infos if info[4]]
        if not ips:
            raise SSRFError(f"No DNS addresses found for '{hostname}'.")
        for ip_str in ips:
            _check_ip_public(ip_str)
        pinned_ip = ips[0]

    normalized = urlunparse((scheme, parsed.netloc, parsed.path or "/", parsed.params, parsed.query, ""))
    return normalized, hostname, port, pinned_ip


async def fetch_public_url_text(
    raw_url: str,
    *,
    max_bytes: int = 2 * 1024 * 1024,
    timeout_seconds: float = 10.0,
    max_redirects: int = 3,
    transport: Optional[httpx.AsyncBaseTransport] = None,
) -> Tuple[str, str]:
    """Fetch a public URL with per-hop SSRF validation, DNS pinning, and size/timeout bounds.

    Returns:
        (final_url, decoded_utf8_text)
    """
    current_url = str(raw_url or "").strip()
    headers_base = {
        "User-Agent": "SpecCraft-AI/1.0",
        "Accept": "application/json, application/yaml, text/yaml, text/plain;q=0.9",
    }

    async with httpx.AsyncClient(
        timeout=timeout_seconds,
        follow_redirects=False,
        trust_env=False,
        transport=transport,
    ) as client:
        for hop in range(max_redirects + 1):
            normalized, hostname, port, pinned_ip = validate_public_http_url(current_url)
            parsed = urlparse(normalized)

            if transport is None:
                # Pin TCP connection to the validated IP to guard against DNS rebinding.
                ip_host = f"[{pinned_ip}]" if ":" in pinned_ip else pinned_ip
                target_url = urlunparse((parsed.scheme, f"{ip_host}:{port}", parsed.path, parsed.params, parsed.query, ""))
                req_headers = {**headers_base, "Host": parsed.netloc}
                extensions = {"sni_hostname": hostname} if parsed.scheme == "https" else {}
            else:
                target_url = normalized
                req_headers = headers_base
                extensions = {}

            async with client.stream("GET", target_url, headers=req_headers, extensions=extensions) as resp:
                if resp.status_code in {301, 302, 303, 307, 308}:
                    location = resp.headers.get("location")
                    if not location:
                        raise SSRFError("Redirect response missing Location header.")
                    if hop >= max_redirects:
                        raise SSRFError(f"Exceeded maximum of {max_redirects} redirects.")
                    current_url = urljoin(normalized, location)
                    continue

                if resp.status_code >= 400:
                    raise ValueError(f"Remote server returned HTTP {resp.status_code}.")

                data = bytearray()
                async for chunk in resp.aiter_bytes():
                    if len(data) + len(chunk) > max_bytes:
                        raise ValueError(f"Specification exceeds {max_bytes // (1024 * 1024)} MB size limit.")
                    data.extend(chunk)

                try:
                    return normalized, bytes(data).decode("utf-8")
                except UnicodeDecodeError as err:
                    raise ValueError("Fetched specification is not valid UTF-8 text.") from err

    raise SSRFError("Too many redirects.")
