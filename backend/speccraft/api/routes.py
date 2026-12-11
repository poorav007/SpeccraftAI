"""API routes for SpecCraft AI HTTP bridge.

Provides REST endpoints for codebase upload, static AST route extraction,
OpenAPI 3.0 generation, and specification validation.
"""

from __future__ import annotations

import hashlib
import io
import json
import string
import re
import yaml
from typing import Any, Dict, List, Literal, Optional, Tuple, Union
from urllib.parse import quote, urlparse

import httpx
from fastapi import APIRouter, File, Form, HTTPException, Request, Response, UploadFile, status
from pydantic import BaseModel, Field, ConfigDict, model_validator
from speccraft.ai import AIEnricherService
from speccraft.diff_engine import SpecDiffEngine, check_budget
from speccraft.exporters import (
    ExportManager,
    MockServerGenerator,
    PostmanCollectionExporter,
    SDKGenerator,
)
from speccraft.models import ExtractionResult
from speccraft.openapi_generator import OpenAPIGenerator
from speccraft.reader import MAX_ARCHIVE_SIZE_BYTES, ArchiveSecurityError
from speccraft.route_extractor import RouteExtractor
from speccraft.schema_validator import OpenAPISchemaValidator, ValidationReport
from speccraft.utils.path_safety import FileTooLargeError, PathSecurityError
from speccraft.utils.url_safety import SSRFError, fetch_public_url_text

api_router = APIRouter()


async def github_read(client, url, headers, limit=MAX_ARCHIVE_SIZE_BYTES):
    async with client.stream("GET", url, headers=headers) as response:
        data = bytearray()
        async for chunk in response.aiter_bytes():
            if len(data) + len(chunk) > limit:
                raise HTTPException(413, "GitHub response exceeds the size limit.")
            data.extend(chunk)
        return httpx.Response(response.status_code, content=bytes(data))


class ParseSpecificationRequest(BaseModel):
    text: str
    format: Literal["json", "yaml"] = "json"


class ImportSpecRequest(BaseModel):
    text: str = Field(..., min_length=1)
    format: Optional[Literal["json", "yaml"]] = None


class FetchSpecUrlRequest(BaseModel):
    url: str = Field(..., min_length=1)


_OPENAPI_METHODS = {"get", "post", "put", "delete", "patch", "options", "head", "trace"}


def openapi_spec_to_endpoints(spec_dict: Dict[str, Any]) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """Derive spec-only endpoint records without inventing source links or AST facts."""
    endpoints: List[Dict[str, Any]] = []
    paths = spec_dict.get("paths")
    if isinstance(paths, dict):
        for path_str, path_item in paths.items():
            if not isinstance(path_item, dict):
                continue
            path_params = path_item.get("parameters") if isinstance(path_item.get("parameters"), list) else []
            for method_key, operation in path_item.items():
                if method_key.lower() not in _OPENAPI_METHODS or not isinstance(operation, dict):
                    continue
                op_params = operation.get("parameters") if isinstance(operation.get("parameters"), list) else []
                endpoints.append({
                    "method": method_key.upper(),
                    "path": path_str,
                    "operation_id": operation.get("operationId"),
                    "summary": operation.get("summary") or "",
                    "description": operation.get("description") or "",
                    "tags": operation.get("tags") if isinstance(operation.get("tags"), list) else [],
                    "parameters": [*path_params, *op_params],
                    "request_body": operation.get("requestBody"),
                    "responses": operation.get("responses") if isinstance(operation.get("responses"), dict) else {},
                    "deprecated": bool(operation.get("deprecated", False)),
                    "source_file": None,
                    "line_number": None,
                    "provenance": {
                        "origin_type": "human-authored",
                        "source_file": None,
                        "line_number": None,
                        "extraction_method": "openapi-import",
                        "snippet_excerpt": [],
                    },
                })
    components = spec_dict.get("components")
    schemas = components.get("schemas", {}) if isinstance(components, dict) and isinstance(components.get("schemas"), dict) else {}
    return endpoints, schemas


def _parse_and_validate_spec_text(text: str, explicit_format: Optional[str] = None) -> Dict[str, Any]:
    fmt = explicit_format
    document = None
    if fmt == "json":
        document = json.loads(text)
    elif fmt == "yaml":
        document = yaml.safe_load(text)
    else:
        try:
            document = json.loads(text)
            fmt = "json"
        except Exception:
            document = yaml.safe_load(text)
            fmt = "yaml"

    if not isinstance(document, dict):
        raise ValueError("Specification must be a JSON/YAML object.")
    check_budget(document)
    encoded = json.dumps(document, allow_nan=False)
    if json.loads(encoded) != document:
        raise ValueError("YAML must use JSON-compatible string mapping keys.")

    report = OpenAPISchemaValidator().validate(document).model_dump()
    if not report["is_valid"]:
        first_err = report["errors"][0]["message"] if report["errors"] else "Specification failed OpenAPI validation."
        raise HTTPException(
            status_code=422,
            detail={"message": first_err, "report": report},
        )
    endpoints, schemas = openapi_spec_to_endpoints(document)
    return {
        "spec": document,
        "report": report,
        "endpoints": endpoints,
        "schemas": schemas,
        "format": fmt,
        "source_fingerprint": hashlib.sha256(text.encode("utf-8")).hexdigest(),
    }


@api_router.post("/spec/import", summary="Import and Validate OpenAPI JSON/YAML Document")
async def import_specification(payload: ImportSpecRequest) -> Dict[str, Any]:
    """Parse and validate an uploaded/pasted OpenAPI specification as a spec-only project."""
    try:
        return _parse_and_validate_spec_text(payload.text, payload.format)
    except HTTPException:
        raise
    except Exception as err:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid OpenAPI JSON/YAML specification: {err}",
        )


@api_router.post("/spec/fetch-url", summary="Safely Fetch and Import Public OpenAPI URL")
async def fetch_specification_url(payload: FetchSpecUrlRequest) -> Dict[str, Any]:
    """Fetch a public OpenAPI JSON/YAML URL with SSRF protection and validate it."""
    try:
        final_url, text = await fetch_public_url_text(payload.url)
    except SSRFError as err:
        raise HTTPException(status_code=400, detail=str(err))
    except ValueError as err:
        raise HTTPException(status_code=422, detail=str(err))
    except httpx.HTTPError as err:
        raise HTTPException(status_code=502, detail=f"Failed to fetch public OpenAPI URL: {err}")

    try:
        parsed = _parse_and_validate_spec_text(text, None)
        return {**parsed, "resolved_url": final_url}
    except HTTPException:
        raise
    except Exception as err:
        raise HTTPException(status_code=422, detail=f"Fetched document is not a valid OpenAPI JSON/YAML specification: {err}")


@api_router.post("/spec/parse")
async def parse_specification(payload: ParseSpecificationRequest) -> Dict[str, Any]:
    """Parse editor text without regenerating or losing authored fields."""
    try:
        document = json.loads(payload.text) if payload.format == "json" else yaml.safe_load(payload.text)
        if not isinstance(document, dict):
            raise ValueError("Specification must be an object.")
        # Require JSON-compatible YAML, rejecting dates, non-string keys and cycles.
        check_budget(document)
        encoded = json.dumps(document, allow_nan=False)
        if json.loads(encoded) != document:
            raise ValueError("YAML must use JSON-compatible string mapping keys.")
        report = OpenAPISchemaValidator().validate(document).model_dump()
        return {"spec": document if report["is_valid"] else None, "report": report}
    except Exception:
        raise HTTPException(status_code=422, detail="Invalid specification. Check syntax, structure and JSON-compatible YAML values.")


class CodeParseRequest(BaseModel):
    """Payload for direct code snippet extraction."""
    project_id: Optional[str] = None
    code: str = Field(..., description="Raw Python/FastAPI route code")
    filename: str = Field(default="main.py", description="Virtual file name for AST parsing")


class GitHubParseRequest(BaseModel):
    """Payload for fetching and parsing a public GitHub repository."""
    project_id: Optional[str] = None
    repo_url: str = Field(..., description="Public GitHub repo URL, e.g. https://github.com/owner/repo")
    ref: Optional[str] = Field(default=None, description="Optional branch, tag, or commit ref")
    subfolder: Optional[str] = Field(default=None, description="Optional repository subfolder")


class ReviewDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    decision: Literal["approved", "blocked", "deferred"]
    endpoint: str = Field(min_length=1, max_length=512)
    severity: Literal["breaking", "potentially_breaking", "unknown", "non_breaking", "documentation_only"] = "unknown"
    one_line_impact: str = Field(default="", max_length=1000)
    decided_at: Optional[str] = Field(default=None, max_length=64)
    revision: Optional[str] = Field(default=None, min_length=1, max_length=128)


class GitHubPRReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    owner: str = Field(pattern=r"^[A-Za-z0-9_.-]{1,100}$")
    repo: str = Field(pattern=r"^[A-Za-z0-9_.-]{1,100}$")
    pr_number: int = Field(ge=1)
    decisions: List[ReviewDecision] = Field(default_factory=list, max_length=200)
    summary_note: Optional[str] = Field(default=None, max_length=1000)
    revision: Optional[str] = Field(default=None, min_length=1, max_length=128)

    @model_validator(mode="after")
    def check_revision(self):
        if any(item.revision != self.revision for item in self.decisions):
            raise ValueError("Decisions must match the preview revision.")
        return self


class GitHubPRCompareRequest(BaseModel):
    """Read-only comparison of a GitHub Pull Request or base/head branch pair."""
    repo_or_pr_url: str = Field(..., min_length=1)
    base_ref: Optional[str] = Field(default=None)
    head_ref: Optional[str] = Field(default=None)
    pr_number: Optional[int] = Field(default=None, ge=1)


_GITHUB_SEGMENT_RE = re.compile(r"^[A-Za-z0-9_.-]+$")


def parse_github_repo_url(repo_url: str, explicit_ref: Optional[str] = None) -> Tuple[str, str, Optional[str]]:
    """Validate and extract (owner, repo, ref) from a GitHub HTTPS URL (prevents SSRF)."""
    parsed = urlparse(str(repo_url or "").strip())
    if parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.port not in {None, 443}:
        raise ValueError("Use a clean public GitHub URL.")
    if parsed.scheme != "https" or (parsed.hostname or "").lower() not in {"github.com", "www.github.com"}:
        raise ValueError("URL must be a public https://github.com/<owner>/<repo> URL.")

    parts = [p for p in parsed.path.strip("/").split("/") if p]
    if len(parts) < 2:
        raise ValueError("URL must include both owner and repository name.")

    owner = parts[0]
    repo = parts[1][:-4] if parts[1].endswith(".git") else parts[1]
    if owner in {".", ".."} or repo in {".", ".."} or not _GITHUB_SEGMENT_RE.match(owner) or not _GITHUB_SEGMENT_RE.match(repo):
        raise ValueError("Invalid GitHub owner or repository characters.")

    ref = (explicit_ref or "").strip() or None
    if ref is None and len(parts) >= 4 and parts[2] == "tree":
        ref = "/".join(parts[3:])
    if ref and (len(ref) > 255 or any(p in {"", ".", ".."} for p in ref.split("/"))):
        raise ValueError("Invalid Git ref.")
    return owner, repo, ref


def markdown_field(value: str) -> str:
    value = re.sub(r"(?i)\b(?:authorization\s*[:=]\s*(?:bearer\s+)?|bearer\s+|(?:api[_-]?key|token|password|authorization)\s*[:=]\s*)[^\s,;]+", "[redacted]", str(value))
    value = re.sub(r"(?:github_pat_|gh[pousr]_|sk-|AIza)[A-Za-z0-9_-]+", "[redacted]", value)
    # Character references render as literal text in GitHub Markdown tables.
    return "".join(f"&#{ord(c)};" if c in string.punctuation and c != "/" else c
                   for c in " ".join(value.split()))


def format_pr_review_markdown(decisions, summary_note=None) -> str:
    approved = sum(d["decision"] == "approved" for d in decisions)
    blocked = sum(d["decision"] == "blocked" for d in decisions)
    lines = [
        "## SpecCraft AI — Comment preview (not posted)", "",
        ("API Review Blocked · " if blocked else "") + f"**Approved**: `{approved}` | **Blocked**: `{blocked}`", "",
    ]
    if summary_note:
        lines.extend([markdown_field(summary_note), ""])
    labels = {"approved": "✅ APPROVED", "blocked": "🚨 BLOCKED", "deferred": "DEFERRED"}
    if decisions:
        lines.extend(["| Decision | Endpoint | Severity | Impact |", "| --- | --- | --- | --- |"])
    for item in decisions:
        fields = [labels[item["decision"]], item["endpoint"], item.get("severity", "unknown"), item.get("one_line_impact", "")]
        lines.append("| " + " | ".join(markdown_field(v) for v in fields) + " |")
    return "\n".join(lines)


class GenerateSpecRequest(BaseModel):
    """Request payload for OpenAPI 3.0 generation."""
    extraction_result: Optional[Dict[str, Any]] = Field(default=None, description="Extracted AST data")
    code: Optional[str] = Field(default=None, description="Direct code snippet if not pre-extracted")
    filename: Optional[str] = Field(default="main.py", description="Virtual filename if code provided")
    title: str = Field(default="SpecCraft API", description="API Title for OpenAPI info")
    version: str = Field(default="1.0.0", description="API Version")
    description: Optional[str] = Field(default=None, description="API Description")
    format: str = Field(default="json", description="Output format ('json' or 'yaml')")


class ValidateSpecRequest(BaseModel):
    """Request payload for OpenAPI 3.0 specification validation."""
    spec: Union[Dict[str, Any], str] = Field(..., description="OpenAPI specification as dictionary, JSON, or YAML string")


class DiffRequest(BaseModel):
    """Request payload for comparing two OpenAPI specifications."""
    baseline_spec: Union[Dict[str, Any], str] = Field(..., description="Baseline OpenAPI specification (S1)")
    target_spec: Union[Dict[str, Any], str] = Field(..., description="Target OpenAPI specification (S2)")


class ValidatedExport(BaseModel):
    spec: Union[Dict[str, Any], str]

    @model_validator(mode="after")
    def check_export(self):
        try:
            document = SpecDiffEngine._parse_spec_input(self.spec)
            check_budget(document)
            report = OpenAPISchemaValidator().validate(document)
        except (ValueError, AttributeError, TypeError, RecursionError):
            raise ValueError("Invalid OpenAPI document.")
        if not report.is_valid:
            raise ValueError("Specification failed export validation.")
        self.spec = document
        if hasattr(self, "validation_report"):
            self.validation_report = report.model_dump()
        return self


class ExportSpecRequest(ValidatedExport):
    """Request payload for exporting an OpenAPI specification to another format."""
    spec: Union[Dict[str, Any], str] = Field(..., description="OpenAPI 3.0 specification dictionary, JSON, or YAML string")
    validation_report: Optional[Dict[str, Any]] = Field(
        default=None,
        description="Optional pre-computed validation report to include in bundle exports",
    )
    brand_name: str = Field(
        default="SpecCraft AI",
        description="Optional client or agency brand name for white-label handoff exports",
    )


class ExportSDKRequest(ValidatedExport):
    """Request payload for generating TypeScript or Python client SDKs."""
    spec: Union[Dict[str, Any], str] = Field(..., description="OpenAPI 3.0 specification")
    language: Literal["typescript", "python"] = Field(default="typescript")


class EnrichEndpointRequest(BaseModel):
    """Request payload for AI endpoint documentation enrichment."""
    method: str = Field(..., description="HTTP method (immutable AST fact)")
    path: str = Field(..., description="Endpoint path template (immutable AST fact)")
    operation_id: Optional[str] = Field(default=None)
    summary: Optional[str] = Field(default=None)
    description: Optional[str] = Field(default=None)
    tags: List[str] = Field(default_factory=list)
    parameters: List[Dict[str, Any]] = Field(default_factory=list)
    request_body: Optional[Dict[str, Any]] = Field(default=None)


class ExplainSchemaFieldRequest(BaseModel):
    """Request payload for plain-language explanation of a schema/parameter field."""
    field_name: str = Field(..., description="Field or parameter name")
    field_type: str = Field(default="string", description="Data type")
    location: str = Field(default="body", description="Parameter or body location")
    required: bool = Field(default=False)
    endpoint_path: str = Field(default="")
    endpoint_method: str = Field(default="")
    existing_description: Optional[str] = Field(default=None)


class SummarizeDiffRequest(BaseModel):
    """Request payload for AI diff summarization and mobile card generation."""
    summary: Dict[str, Any] = Field(default_factory=dict)
    changes: List[Dict[str, Any]] = Field(default_factory=list)


class AssistantQueryRequest(BaseModel):
    """Bounded contextual AI Assistant query payload."""
    prompt: str = Field(..., min_length=1, max_length=2000)
    project_id: Optional[str] = None
    project_origin: Optional[str] = None
    base_spec_revision: int = 0
    screen: Literal["import", "analysis", "editor", "diff", "export"] = "import"
    selected_endpoint: Optional[Dict[str, Any]] = None
    spec_fragment: Optional[Dict[str, Any]] = None
    project_summary: Dict[str, Any] = Field(default_factory=dict)
    diagnostics: List[Dict[str, Any]] = Field(default_factory=list)
    validation_errors: List[Dict[str, Any]] = Field(default_factory=list)
    diff_summary: Optional[Dict[str, Any]] = None
    diff_changes: List[Dict[str, Any]] = Field(default_factory=list)
    diff_baseline_id: Optional[str] = None
    diff_target_id: Optional[str] = None
    quality_issues: List[Dict[str, Any]] = Field(default_factory=list)
    source_evidence: List[Dict[str, Any]] = Field(default_factory=list)
    history: List[Dict[str, str]] = Field(default_factory=list)


def _build_enricher_from_request(request: Request) -> AIEnricherService:
    """Resolve server-default or session BYOK headers safely without logging credentials."""
    provider_hdr = (request.headers.get("X-SpecCraft-AI-Provider") or "").strip().lower()
    key_hdr = (request.headers.get("X-SpecCraft-AI-Key") or "").strip()
    if not provider_hdr or provider_hdr == "server":
        return AIEnricherService(ai_provider="", api_key="", ai_base_url="")

    if provider_hdr == "ollama":
        raise HTTPException(403, "Local provider proxy is unavailable on the public API.")

    if provider_hdr in {"gemini", "openai"}:
        return AIEnricherService(ai_base_url="", api_key=key_hdr, ai_provider=provider_hdr)

    return AIEnricherService(
        ai_provider="", api_key="", ai_base_url="",
        explicit_provider_error="Unsupported AI provider.",
    )


@api_router.get("/health", summary="Health Check")
async def health_check() -> Dict[str, Any]:
    """Returns backend service health status, version, and supported framework capabilities."""
    return {
        "status": "healthy",
        "service": "speccraft-api-bridge",
        "version": "0.1.0",
        "supported_frameworks": ["fastapi", "flask", "express"],
        "capabilities": [
            "ast_extraction",
            "openapi_generation",
            "schema_validation",
            "postman_export",
            "ai_enrichment",
            "sdk_generation",
            "mock_server_generation",
            "incremental_caching",
        ],
    }


@api_router.post(
    "/parse",
    summary="Extract API Routes and Schemas",
    response_model=Dict[str, Any],
)
async def parse_codebase(
    file: Optional[UploadFile] = File(None),
    code: Optional[str] = Form(None),
    filename: Optional[str] = Form("main.py"),
    project_id: Optional[str] = Form(None),
) -> Dict[str, Any]:
    """Statically parse uploaded code or archive and return normalized routes and diagnostics.

    Supports multipart file upload (.zip archive or .py file) or form field 'code'.
    Never executes uploaded code — pure static AST analysis only.
    """
    extractor = RouteExtractor()

    # 1. Archive or file upload
    if file is not None:
        file_bytes = await file.read()
        fname = file.filename or "uploaded_file"

        try:
            if fname.lower().endswith(".zip"):
                result = extractor.extract_from_zip(file_bytes)
            else:
                code_str = file_bytes.decode("utf-8", errors="replace")
                result = extractor.extract_from_code_string(code_str, filename=fname)
        except ArchiveSecurityError as sec_err:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Archive rejected (Security Guard): {sec_err}",
            )
        except FileTooLargeError as size_err:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"File exceeds size limit: {size_err}",
            )
        except Exception as ex:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Failed to parse source: {ex}",
            )
    # 2. Raw code snippet passed in form
    elif code:
        result = extractor.extract_from_code_string(code, filename=filename or "main.py")
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Must provide either an uploaded 'file' (.zip/.py) or 'code' parameter.",
        )

    # Reject if critical security error (Zip-Slip or archive limits) was flagged
    for d in result.diagnostics:
        if d.code.value == "SC-E002":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Archive rejected (Security Guard): {d.message}",
            )

    return {**result.model_dump(), "source_fingerprint": hashlib.sha256(file_bytes if file is not None else code.encode()).hexdigest()}


@api_router.post(
    "/parse/json",
    summary="Parse Code from JSON body",
    response_model=Dict[str, Any],
)
async def parse_code_json(payload: CodeParseRequest) -> Dict[str, Any]:
    """Extract routes from a JSON body containing code string."""
    extractor = RouteExtractor()
    result = extractor.extract_from_code_string(payload.code, filename=payload.filename)
    return {**result.model_dump(), "source_fingerprint": hashlib.sha256(payload.code.encode()).hexdigest()}


@api_router.post(
    "/parse/github",
    summary="Fetch & Parse Public GitHub Repository",
    response_model=Dict[str, Any],
)
async def parse_github_repo(payload: GitHubParseRequest) -> Dict[str, Any]:
    """Safely download a public GitHub repo archive (<=10MB) and run static analysis."""
    try:
        owner, repo, ref = parse_github_repo_url(payload.repo_url, payload.ref)
    except ValueError as err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(err))

    zip_url = f"https://api.github.com/repos/{owner}/{repo}/zipball"
    if ref:
        zip_url = f"{zip_url}/{quote(ref, safe='')}"

    headers = {"Accept": "application/vnd.github+json", "User-Agent": "SpecCraft-AI"}

    try:
        async with httpx.AsyncClient(timeout=20.0, follow_redirects=True) as client:
            resp = await github_read(client, zip_url, headers)
    except httpx.HTTPError as err:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Failed to download GitHub repository: {err}",
        )

    if resp.status_code == 404:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"GitHub repository '{owner}/{repo}' (or branch '{ref or 'default'}') was not found or is private.",
        )
    if resp.status_code >= 400:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"GitHub API returned HTTP {resp.status_code}.",
        )
    if len(resp.content) > MAX_ARCHIVE_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Repository archive exceeds 10 MB limit ({len(resp.content)} bytes).",
        )

    try:
        result = RouteExtractor().extract_from_zip(resp.content, subfolder=payload.subfolder)
    except ValueError as err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(err))
    for d in result.diagnostics:
        if d.code.value == "SC-E002":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=d.message)

    return {**result.model_dump(), "source_fingerprint": hashlib.sha256(resp.content).hexdigest()}


@api_router.post(
    "/github/pr-compare",
    summary="Read-Only GitHub PR / Base-vs-Head API Contract Review",
    response_model=Dict[str, Any],
)
async def compare_github_pr(payload: GitHubPRCompareRequest) -> Dict[str, Any]:
    """Compare two GitHub refs or an accessible public PR without posting external comments."""
    raw_url = str(payload.repo_or_pr_url or "").strip()
    pr_match = re.match(
        r"^https://github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\.git)?/pull/(\d+)(?:/.*)?$",
        raw_url,
    )
    if pr_match:
        owner, repo, pr_num = pr_match.group(1), pr_match.group(2), int(pr_match.group(3))
    else:
        try:
            owner, repo, _ = parse_github_repo_url(raw_url)
        except ValueError as err:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(err))
        pr_num = payload.pr_number

    headers = {"Accept": "application/vnd.github+json", "User-Agent": "SpecCraft-AI"}

    base_ref = (payload.base_ref or "").strip() or None
    head_ref = (payload.head_ref or "").strip() or None
    base_sha = None
    head_sha = None

    async with httpx.AsyncClient(timeout=20.0, follow_redirects=True) as client:
        if pr_num and (not base_ref or not head_ref):
            pr_url = f"https://api.github.com/repos/{owner}/{repo}/pulls/{pr_num}"
            try:
                pr_resp = await github_read(client, pr_url, headers, 1024 * 1024)
            except httpx.HTTPError as err:
                raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"Failed to query GitHub PR: {err}")
            if pr_resp.status_code == 404:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Pull request #{pr_num} on '{owner}/{repo}' was not found or is private.")
            if pr_resp.status_code in (403, 429):
                raise HTTPException(status_code=pr_resp.status_code, detail="GitHub API rate limit or permission denied when reading PR metadata.")
            if pr_resp.status_code >= 400:
                raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"GitHub PR lookup failed (HTTP {pr_resp.status_code}).")
            pr_data = pr_resp.json()
            base_sha = pr_data.get("base", {}).get("sha")
            head_sha = pr_data.get("head", {}).get("sha")
            base_ref = base_ref or base_sha or pr_data.get("base", {}).get("ref")
            head_ref = head_ref or head_sha or pr_data.get("head", {}).get("ref")

        if not base_ref or not head_ref:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Provide a Pull Request URL/number or both base and head refs to compare.",
            )
        if base_ref == head_ref:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Base ref and head ref cannot be identical ('{base_ref}').",
            )

        async def fetch_zip(ref_name: str) -> bytes:
            z_url = f"https://api.github.com/repos/{owner}/{repo}/zipball/{quote(ref_name, safe='')}"
            try:
                r = await github_read(client, z_url, headers)
            except httpx.HTTPError as err:
                raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"Failed to download '{ref_name}': {err}")
            if r.status_code == 404:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Ref '{ref_name}' on '{owner}/{repo}' not found or private.")
            if r.status_code in (403, 429):
                raise HTTPException(status_code=r.status_code, detail=f"GitHub API rate limit or access denied for '{ref_name}'.")
            if r.status_code >= 400:
                raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"GitHub archive download failed (HTTP {r.status_code}).")
            if len(r.content) > MAX_ARCHIVE_SIZE_BYTES:
                raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail=f"Archive for '{ref_name}' exceeds 10 MB limit.")
            return r.content

        base_bytes = await fetch_zip(base_ref)
        head_bytes = await fetch_zip(head_ref)

    extractor = RouteExtractor()
    base_res = extractor.extract_from_zip(base_bytes)
    head_res = extractor.extract_from_zip(head_bytes)

    if any(d.code.value == "SC-E002" for result in (base_res, head_res) for d in result.diagnostics):
        raise HTTPException(400, "Unsafe GitHub archive rejected.")
    base_spec = OpenAPIGenerator(title=f"{owner}/{repo} ({base_ref})").generate(base_res)
    head_spec = OpenAPIGenerator(title=f"{owner}/{repo} ({head_ref})").generate(head_res)
    diff_report = SpecDiffEngine().compare(base_spec, head_spec).model_dump()

    summary = diff_report.get("summary", {})
    breaking_lines = [
        f"- **BREAKING** {markdown_field(c['method'].upper())} {markdown_field(c['path'])}: {markdown_field(c['description'])}"
        for c in diff_report.get("changes", [])
        if c.get("is_breaking")
    ][:10]
    md_lines = [
        f"## SpecCraft AI — Read-Only API Contract Review (`{owner}/{repo}`)",
        f"- **Base**: {markdown_field(base_ref)}" + (f" ({markdown_field(base_sha[:7])})" if base_sha else ""),
        f"- **Head**: {markdown_field(head_ref)}" + (f" ({markdown_field(head_sha[:7])})" if head_sha else ""),
        f"- **Summary**: {summary.get('total_changes', 0)} change(s) — **{summary.get('breaking_changes', 0)} breaking**, {summary.get('non_breaking_changes', 0)} non-breaking",
    ]
    if breaking_lines:
        md_lines.extend(["", "### Breaking Changes", *breaking_lines])
    if diff_report.get("coverage_notes"):
        md_lines.extend(["", "### Coverage Notes", *[f"- {markdown_field(n)}" for n in diff_report["coverage_notes"][:5]]])

    return {
        "read_only": True,
        "owner": owner,
        "repo": repo,
        "pr_number": pr_num,
        "base_ref": base_ref,
        "head_ref": head_ref,
        "base_sha": base_sha,
        "head_sha": head_sha,
        "base_spec": base_spec,
        "head_spec": head_spec,
        "diff_report": diff_report,
        "comment_markdown": "\n".join(md_lines),
    }


@api_router.post("/github/comment-preview")
@api_router.post(
    "/github/pr-review",
    summary="Preview a GitHub comment locally",
)
async def preview_github_pr_review(payload: GitHubPRReviewRequest) -> Dict[str, Any]:
    decisions = [item.model_dump() for item in payload.decisions]
    return {"posted": False, "reason": "Preview only. No comment was posted.",
            "comment_markdown": format_pr_review_markdown(decisions, payload.summary_note)}


@api_router.post(
    "/generate",
    summary="Generate OpenAPI 3.0.3 Specification",
    response_model=Dict[str, Any],
)
async def generate_openapi_spec(payload: GenerateSpecRequest) -> Dict[str, Any]:
    """Generate OpenAPI 3.0.3 JSON or YAML specification from extracted routes or code."""
    extractor = RouteExtractor()

    if payload.extraction_result:
        try:
            extraction_res = ExtractionResult.model_validate(payload.extraction_result)
        except Exception as val_err:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Invalid extraction_result schema: {val_err}",
            )
    elif payload.code:
        extraction_res = extractor.extract_from_code_string(payload.code, filename=payload.filename or "main.py")
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Must provide either 'extraction_result' or 'code' to generate OpenAPI specification.",
        )

    generator = OpenAPIGenerator(
        title=payload.title,
        version=payload.version,
        description=payload.description,
    )

    if payload.format.lower() == "yaml":
        spec_yaml = generator.to_yaml(extraction_res)
        return {
            "format": "yaml",
            "spec": spec_yaml,
        }
    else:
        spec_dict = generator.generate(extraction_res)
        return {
            "format": "json",
            "spec": spec_dict,
        }


@api_router.post(
    "/validate",
    summary="Validate OpenAPI Specification",
    response_model=Dict[str, Any],
)
async def validate_openapi_spec(payload: ValidateSpecRequest) -> Dict[str, Any]:
    """Validate an OpenAPI 3.0 specification for structure, $ref integrity, and path parameter parity."""
    validator = OpenAPISchemaValidator()
    try:
        document = SpecDiffEngine._parse_spec_input(payload.spec)
        check_budget(document)
        return validator.validate(document).model_dump()
    except (ValueError, AttributeError, TypeError, RecursionError):
        raise HTTPException(422, "Invalid OpenAPI document.")


@api_router.post(
    "/diff",
    summary="Compare OpenAPI Specifications",
    response_model=Dict[str, Any],
)
async def diff_openapi_specs(payload: DiffRequest) -> Dict[str, Any]:
    """Compare baseline and target OpenAPI specifications and classify breaking vs non-breaking changes."""
    engine = SpecDiffEngine()
    try:
        documents = [engine._parse_spec_input(spec) for spec in (payload.baseline_spec, payload.target_spec)]
        for document in documents:
            check_budget(document)
            if not OpenAPISchemaValidator().validate(document).is_valid:
                raise ValueError("Comparison input failed OpenAPI validation.")
        report = engine.compare(*documents)
        return report.model_dump()
    except Exception as ex:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Failed to compare specifications: {ex}",
        )


@api_router.post(
    "/export/postman",
    summary="Convert OpenAPI to Postman Collection v2.1",
    response_model=Dict[str, Any],
)
async def export_postman_collection(payload: ExportSpecRequest) -> Dict[str, Any]:
    """Convert an OpenAPI 3.0 specification into a Postman Collection v2.1 JSON document."""
    exporter = PostmanCollectionExporter()
    try:
        return exporter.convert(payload.spec)
    except Exception as ex:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Failed to export Postman collection: {ex}",
        )


@api_router.post(
    "/export/yaml",
    summary="Convert OpenAPI Specification to YAML",
    response_model=Dict[str, Any],
)
async def export_openapi_yaml(payload: ExportSpecRequest) -> Dict[str, Any]:
    """Serialize an OpenAPI 3.0 specification into clean YAML."""
    manager = ExportManager()
    try:
        return {"format": "yaml", "content": manager.to_openapi_yaml(payload.spec)}
    except Exception as ex:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Failed to serialize YAML: {ex}",
        )


@api_router.post(
    "/export/bundle",
    summary="Download Complete API Documentation Bundle (.zip)",
)
async def export_documentation_bundle(payload: ExportSpecRequest) -> Response:
    """Package OpenAPI JSON/YAML, Postman v2.1 collection, and validation report into a ZIP."""
    manager = ExportManager()
    try:
        bundle_bytes = manager.export_bundle_zip(payload.spec, payload.validation_report)
    except Exception as ex:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Failed to generate export bundle: {ex}",
        )

    return Response(
        content=bundle_bytes,
        media_type="application/zip",
        headers={
            "Content-Disposition": 'attachment; filename="speccraft-export-bundle.zip"'
        },
    )


@api_router.post(
    "/ai/enrich-endpoint",
    summary="Suggest OpenAPI Endpoint Documentation with AI",
    response_model=Dict[str, Any],
)
async def ai_enrich_endpoint(
    payload: EnrichEndpointRequest,
    request: Request,
) -> Dict[str, Any]:
    """Generate human-reviewable summary, description, and tag suggestions without altering AST facts."""
    service = _build_enricher_from_request(request)
    proposal = await service.enrich_endpoint_docs(payload.model_dump())
    return proposal.model_dump()


@api_router.post(
    "/ai/explain-schema",
    summary="Explain a Schema Field or Parameter with AI",
    response_model=Dict[str, Any],
)
async def ai_explain_schema_field(
    payload: ExplainSchemaFieldRequest,
    request: Request,
) -> Dict[str, Any]:
    """Generate a plain-language explanation and example value for a field."""
    service = _build_enricher_from_request(request)
    explanation = await service.explain_schema_field(payload.model_dump())
    return explanation.model_dump()


@api_router.post(
    "/ai/summarize-diff",
    summary="Summarize OpenAPI Spec Changes & Generate Mobile Review Cards",
    response_model=Dict[str, Any],
)
async def ai_summarize_diff(
    payload: SummarizeDiffRequest,
    request: Request,
) -> Dict[str, Any]:
    """Generate an executive diff summary plus mobile-ready cards array with payload size caps."""
    service = _build_enricher_from_request(request)
    summary = await service.summarize_diff(payload.model_dump())
    return summary.model_dump()


@api_router.post(
    "/ai/assistant",
    summary="Contextual AI Assistant Query & Reviewable Doc Patch",
    response_model=Dict[str, Any],
)
async def ai_assistant_query(
    payload: AssistantQueryRequest,
    request: Request,
) -> Dict[str, Any]:
    """Handle contextual AI Assistant questions with secret redaction and validated output."""
    service = _build_enricher_from_request(request)
    response = await service.answer_assistant_query(payload.model_dump())
    return response.model_dump()


@api_router.post(
    "/export/handoff-html",
    summary="Generate White-Label Printable Client Handoff Report (HTML/PDF)",
)
async def export_handoff_html(payload: ExportSpecRequest) -> Response:
    """Generate a self-contained @media print HTML client handoff report with XSS escaping."""
    manager = ExportManager()
    try:
        html_doc = manager.to_handoff_html(
            payload.spec,
            validation_report=payload.validation_report,
            brand_name=payload.brand_name,
        )
    except Exception as ex:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Failed to generate handoff HTML: {ex}",
        )

    return Response(
        content=html_doc,
        media_type="text/html; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="client-api-handoff.html"'
        },
    )


@api_router.post(
    "/export/sdk",
    summary="Generate TypeScript or Python API Client SDK",
    response_model=Dict[str, Any],
)
async def export_sdk_code(payload: ExportSDKRequest) -> Dict[str, Any]:
    """Generate a typed TypeScript or Python client SDK from an OpenAPI specification."""
    generator = SDKGenerator()
    try:
        files = generator.generate(payload.spec, language=payload.language)
        return {"language": payload.language, "files": files}
    except Exception as ex:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Failed to generate SDK: {ex}",
        )


@api_router.post(
    "/export/mock-server",
    summary="Generate Standalone FastAPI Mock API Server",
    response_model=Dict[str, Any],
)
async def export_mock_server(payload: ExportSpecRequest) -> Dict[str, Any]:
    """Generate a runnable mock_server.py from an OpenAPI specification."""
    generator = MockServerGenerator()
    try:
        code = generator.to_fastapi_mock_code(payload.spec)
        return {"filename": "mock_server.py", "code": code}
    except Exception as ex:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Failed to generate mock server: {ex}",
        )

