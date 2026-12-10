import io
import zipfile
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient
from speccraft.api.server import app


def _make_zip_bytes(code_str: str) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("repo-sha/app.py", code_str)
    return buf.getvalue()


def test_github_pr_compare_rejects_identical_refs():
    client = TestClient(app)
    res = client.post(
        "/api/github/pr-compare",
        json={
            "repo_or_pr_url": "https://github.com/owner/repo",
            "base_ref": "main",
            "head_ref": "main",
        },
    )
    assert res.status_code == 400
    assert "identical" in res.json()["detail"].lower()


def test_github_pr_compare_success_and_error_states(monkeypatch):
    monkeypatch.setenv("GITHUB_TOKEN", "fixture-only")
    base_zip = _make_zip_bytes(
        "from fastapi import FastAPI\napp = FastAPI()\n@app.get('/items')\ndef list_items():\n    return []\n"
    )
    head_zip = _make_zip_bytes(
        "from fastapi import FastAPI\napp = FastAPI()\n@app.get('/items')\ndef list_items(limit: int):\n    return []\n@app.post('/orders')\ndef create_order():\n    return {}\n"
    )

    def handler(request: httpx.Request) -> httpx.Response:
        assert "authorization" not in request.headers
        assert request.method == "GET"
        url = str(request.url)
        if url.endswith("/pulls/42"):
            return httpx.Response(
                200,
                json={"base": {"ref": "main", "sha": "aaa1111"}, "head": {"ref": "feat", "sha": "bbb2222"}},
            )
        if url.endswith("/zipball/aaa1111"):
            return httpx.Response(200, content=base_zip)
        if url.endswith("/zipball/bbb2222"):
            return httpx.Response(200, content=head_zip)
        if url.endswith("/pulls/404"):
            return httpx.Response(404, json={"message": "Not Found"})
        return httpx.Response(429, json={"message": "Rate limited"})

    transport = httpx.MockTransport(handler)
    real_async_client = httpx.AsyncClient

    def mock_client_factory(*args, **kwargs):
        kwargs["transport"] = transport
        return real_async_client(*args, **kwargs)

    client = TestClient(app)
    with patch("speccraft.api.routes.httpx.AsyncClient", side_effect=mock_client_factory):
        ok_res = client.post(
            "/api/github/pr-compare",
            json={"repo_or_pr_url": "https://github.com/owner/repo/pull/42"},
        )
        assert ok_res.status_code == 200
        body = ok_res.json()
        assert body["read_only"] is True
        assert body["base_sha"] == "aaa1111"
        assert body["head_sha"] == "bbb2222"
        assert body["diff_report"]["summary"]["breaking_changes"] >= 1
        assert "SpecCraft AI" in body["comment_markdown"]

        not_found = client.post(
            "/api/github/pr-compare",
            json={"repo_or_pr_url": "https://github.com/owner/repo/pull/404"},
        )
        assert not_found.status_code == 404
