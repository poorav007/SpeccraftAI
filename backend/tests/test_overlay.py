"""Unit and integration tests for non-destructive speccraft.overlay.json persistence."""

import json
from pathlib import Path

from fastapi.testclient import TestClient

from speccraft.api.server import app
from speccraft.overlay import OverlayEntry, OverlayStore
from speccraft.route_extractor import RouteExtractor


def test_overlay_saves_alphabetically_and_preserves_docs_across_reparse(tmp_path: Path):
    overlay_file = tmp_path / "speccraft.overlay.json"
    store = OverlayStore(overlay_path=overlay_file)

    # Save Z before A to verify alphabetical key sorting on disk
    store.upsert_entry(
        "POST",
        "/orders",
        OverlayEntry(
            summary="AI Approved Order Summary",
            description="Creates an order with full inventory check.",
            tags=["checkout"],
            source="ai-accepted",
        ),
    )
    store.upsert_entry(
        "GET",
        "/health",
        OverlayEntry(summary="Health Probe", source="human"),
    )

    raw_json = json.loads(overlay_file.read_text(encoding="utf-8"))
    assert list(raw_json["entries"].keys()) == ["GET /health", "POST /orders"]

    # Re-parse updated Python code with a newly added query parameter
    code = '''
from fastapi import FastAPI
app = FastAPI()

@app.get("/health")
def check_health():
    return {"ok": True}

@app.post("/orders")
def make_order(priority: bool = False):
    return {"priority": priority}
'''
    extracted = RouteExtractor().extract_from_code_string(code, filename="main.py")
    merged = store.apply_to_extraction_result(extracted)

    assert merged.orphaned_overlay_keys == []
    orders_ep = next(ep for ep in merged.endpoints if ep.path == "/orders")
    # Documentation came from overlay, while new AST parameter & method stay accurate
    assert orders_ep.summary == "AI Approved Order Summary"
    assert orders_ep.description == "Creates an order with full inventory check."
    assert orders_ep.tags == ["checkout"]
    assert orders_ep.enrichment_metadata["overlay_source"] == "ai-accepted"
    assert any(p.name == "priority" for p in orders_ep.parameters)


def test_public_overlay_access_disabled(tmp_path: Path, monkeypatch):
    overlay_file = tmp_path / "speccraft.overlay.json"
    monkeypatch.setenv("SPECCRAFT_OVERLAY_PATH", str(overlay_file))
    client = TestClient(app)
    assert client.get("/api/overlay?project_id=A").status_code == 404
    assert client.put("/api/overlay/entry", json={"method": "get", "path": "/a"}).status_code == 404
    assert client.delete("/api/overlay/entry?key=a").status_code == 404
    assert not overlay_file.exists()
