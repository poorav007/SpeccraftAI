import json
import unittest
import os
import tempfile
from unittest.mock import patch

from starlette.testclient import TestClient
from speccraft.api.server import app


class TestSpecificationEditor(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_round_trip_preserves_authored_fields(self):
        spec = {
            "openapi": "3.0.3",
            "info": {"title": "Authored API", "version": "1", "description": "Keep me"},
            "paths": {"/items": {"get": {"summary": "Human summary", "responses": {
                "200": {"description": "OK", "content": {"application/json": {"example": {"name": "yes", "count": 2}}}}
            }}}},
            "x-team": {"name": "Platform", "enabled": True},
        }
        parsed = self.client.post("/api/spec/parse", json={"text": json.dumps(spec), "format": "json"})
        self.assertTrue(parsed.json()["report"]["is_valid"])
        yaml_text = self.client.post("/api/export/yaml", json={"spec": parsed.json()["spec"]}).json()["content"]
        result = self.client.post("/api/spec/parse", json={"text": yaml_text, "format": "yaml"})
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["spec"], spec)
        edited = yaml_text.replace("Keep me", "Edited YAML")
        result = self.client.post("/api/spec/parse", json={"text": edited, "format": "yaml"})
        self.assertEqual(result.json()["spec"]["info"]["description"], "Edited YAML")

    def test_malformed_and_non_document_inputs_are_rejected(self):
        for text, fmt in [("{", "json"), ("[", "yaml"), ("null", "yaml"), ("[]", "json"), ("x: &x [*x]", "yaml")]:
            with self.subTest(text=text):
                response = self.client.post("/api/spec/parse", json={"text": text, "format": fmt})
                self.assertEqual(response.status_code, 422)
                self.assertNotIn("spec", response.json())

    def test_invalid_contract_never_becomes_canonical(self):
        response = self.client.post("/api/spec/parse", json={"text": '{"paths": {}}', "format": "json"})
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()["report"]["is_valid"])
        self.assertIsNone(response.json()["spec"])

    def test_overlay_isolation_between_project_imports(self):
        with tempfile.TemporaryDirectory() as directory:
            with patch.dict(os.environ, {"SPECCRAFT_OVERLAY_PATH": os.path.join(directory, "overlay.json")}):
                from speccraft.overlay import OverlayEntry, get_overlay_store
                get_overlay_store("A").upsert_entry("GET", "/ping", OverlayEntry(description="Only A"))
                source = "from fastapi import FastAPI\napp = FastAPI()\n@app.get('/ping')\ndef ping():\n    return {}\n"
                a = self.client.post("/api/parse/json", json={"code": source, "project_id": "A"}).json()
                b = self.client.post("/api/parse/json", json={"code": source, "project_id": "B"}).json()
                self.assertNotEqual(a["endpoints"][0]["description"], "Only A")
                self.assertNotEqual(b["endpoints"][0].get("description"), "Only A")
