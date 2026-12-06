import io
import time
import zipfile

from speccraft.api.routes import parse_github_repo_url
from speccraft.exporters import ExportManager
from speccraft.reader import MAX_ARCHIVE_SIZE_BYTES
from speccraft.route_extractor import RouteExtractor


def test_zip_path_traversal_and_oversized_archive_blocked():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("../../etc/passwd.py", "from fastapi import FastAPI\napp = FastAPI()\n")
    res = RouteExtractor().extract_from_zip(buf.getvalue())
    assert any(d.code.value == "SC-E002" for d in res.diagnostics)

    # Oversized compressed archive (> 10 MB)
    huge_payload = b"0" * (MAX_ARCHIVE_SIZE_BYTES + 64)
    res_huge = RouteExtractor().extract_from_zip(huge_payload)
    assert any(d.code.value == "SC-E002" for d in res_huge.diagnostics)


def test_github_url_ssrf_validation():
    owner, repo, ref = parse_github_repo_url("https://github.com/poorav007/SpeccraftAI", "main")
    assert owner == "poorav007"
    assert repo == "SpeccraftAI"
    assert ref == "main"

    for bad_url in [
        "http://github.com/owner/repo",
        "https://169.254.169.254/latest/meta-data",
        "https://evil.example.com/owner/repo",
        "file:///etc/passwd",
        "https://localhost:8000/owner/repo",
    ]:
        try:
            parse_github_repo_url(bad_url)
            assert False, f"Expected ValueError for {bad_url}"
        except ValueError:
            pass


def test_handoff_html_escapes_untrusted_xss_inputs():
    spec = {
        "openapi": "3.0.3",
        "info": {
            "title": "<script>alert('xss')</script>",
            "version": "1.0.0",
            "description": "<img src=x onerror=alert(1)>",
        },
        "paths": {
            "/items/<bad>": {
                "get": {
                    "summary": "<b>Bold</b>",
                    "responses": {"200": {"description": "OK"}},
                }
            }
        },
    }
    html_out = ExportManager().to_handoff_html(spec, brand_name="<script>evil()</script>")
    assert "<script>alert('xss')</script>" not in html_out
    assert "<script>evil()</script>" not in html_out
    assert "<img src=x onerror=alert(1)>" not in html_out
    assert "&lt;script&gt;" in html_out


def test_extraction_performance_benchmark_multi_route():
    lines = ["from fastapi import FastAPI", "app = FastAPI()"]
    for i in range(60):
        lines.append(f"@app.get('/v1/resource_{i}')\ndef get_res_{i}(limit: int = 10):\n    return {{'id': {i}}}\n")
    code = "\n".join(lines)

    t0 = time.perf_counter()
    result = RouteExtractor().extract_from_code_string(code, filename="bench.py")
    elapsed_ms = (time.perf_counter() - t0) * 1000
    assert len(result.endpoints) == 60
    assert elapsed_ms < 2000, f"Unexpectedly slow extraction: {elapsed_ms:.1f}ms"
