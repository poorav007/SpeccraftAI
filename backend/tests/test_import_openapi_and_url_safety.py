import asyncio
import io
import json
import zipfile

import httpx
import pytest
from fastapi.testclient import TestClient

from speccraft.api.server import app
from speccraft.route_extractor import RouteExtractor
from speccraft.utils.url_safety import SSRFError, fetch_public_url_text, validate_public_http_url


client = TestClient(app)


def test_import_openapi_json_and_yaml_spec_only_provenance():
    spec = {
        "openapi": "3.0.3",
        "info": {"title": "Orders API", "version": "1.0.0"},
        "paths": {
            "/orders": {
                "get": {
                    "summary": "List orders",
                    "responses": {"200": {"description": "OK"}},
                }
            }
        },
    }
    res_json = client.post("/api/spec/import", json={"text": json.dumps(spec), "format": "json"})
    assert res_json.status_code == 200
    body = res_json.json()
    assert body["format"] == "json"
    assert len(body["endpoints"]) == 1
    ep = body["endpoints"][0]
    assert ep["source_file"] is None
    assert ep["line_number"] is None
    assert ep["provenance"]["extraction_method"] == "openapi-import"

    yaml_text = (
        "openapi: '3.0.3'\n"
        "info:\n"
        "  title: Orders API\n"
        "  version: '1.0.0'\n"
        "paths:\n"
        "  /orders:\n"
        "    get:\n"
        "      summary: List orders\n"
        "      responses:\n"
        "        '200':\n"
        "          description: OK\n"
    )
    res_yaml = client.post("/api/spec/import", json={"text": yaml_text})
    assert res_yaml.status_code == 200
    assert res_yaml.json()["format"] == "yaml"


def test_import_invalid_openapi_returns_422_diagnostics():
    res = client.post("/api/spec/import", json={"text": '{"openapi": "3.0.3"}'})
    assert res.status_code == 422
    detail = res.json()["detail"]
    assert detail["report"]["is_valid"] is False
    assert len(detail["report"]["errors"]) >= 1


@pytest.mark.parametrize(
    "bad_url",
    [
        "file:///etc/passwd",
        "ftp://example.com/spec.json",
        "http://127.0.0.1/spec.json",
        "http://localhost/spec.json",
        "http://10.0.0.5/spec.json",
        "http://169.254.169.254/latest/meta-data/",
        "https://user:pass@example.com/spec.json",
        "https://example.com:8443/spec.json",
        "http://service.internal/spec.json",
    ],
)
def test_ssrf_url_denials(bad_url):
    with pytest.raises(SSRFError):
        validate_public_http_url(bad_url)

    res = client.post("/api/spec/fetch-url", json={"url": bad_url})
    assert res.status_code == 400


def test_ssrf_blocks_redirect_to_private_network(monkeypatch):
    monkeypatch.setattr(
        "speccraft.utils.url_safety.socket.getaddrinfo",
        lambda host, port, type=None: [(None, None, None, None, ("93.184.216.34", port))],
    )

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(302, headers={"Location": "http://127.0.0.1/admin"})

    transport = httpx.MockTransport(handler)
    with pytest.raises(SSRFError):
        asyncio.run(fetch_public_url_text("https://example.com/openapi.json", transport=transport))


def test_zip_subfolder_filtering():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(
            "repo-main/services/orders/main.py",
            "from fastapi import FastAPI\napp = FastAPI()\n@app.get('/orders')\ndef list_orders():\n    return []\n",
        )
        zf.writestr(
            "repo-main/services/users/main.py",
            "from fastapi import FastAPI\napp = FastAPI()\n@app.get('/users')\ndef list_users():\n    return []\n",
        )
    res = RouteExtractor().extract_from_zip(buf.getvalue(), subfolder="services/orders")
    paths = [ep.path for ep in res.endpoints]
    assert paths == ["/orders"]
