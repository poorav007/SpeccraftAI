import ast
import io
import json
import zipfile

from fastapi.testclient import TestClient

from speccraft.api.server import app
from speccraft.diff_engine import SpecDiffEngine
from speccraft.exporters import MockServerGenerator, PostmanCollectionExporter, SDKGenerator
from speccraft.openapi_generator import OpenAPIGenerator
from speccraft.route_extractor import RouteExtractor
from speccraft.schema_validator import OpenAPISchemaValidator


client = TestClient(app)


def _build_fixture_zip(v2: bool = False) -> bytes:
    buf = io.BytesIO()
    orders_extra_field = "\n    shipping_tier: str" if v2 else ""
    orders_filter = ", status: str = None" if v2 else ""
    orders_doc = '"""List customer orders with optional status filter."""' if v2 else '"""List orders."""'
    item_total_type = "str" if v2 else "float"  # type change with same HTTP 200
    response_line = "    note: str\n" if not v2 else ""  # removed response property in v2

    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(
            "app/models.py",
            (
                "from pydantic import BaseModel\n"
                "from typing import List, Optional\n\n"
                "class Address(BaseModel):\n"
                "    city: str\n"
                "    zip_code: str\n\n"
                "class OrderInput(BaseModel):\n"
                "    customer_id: str\n"
                "    address: Address"
                f"{orders_extra_field}\n\n"
                "class OrderOut(BaseModel):\n"
                "    id: str\n"
                f"    total: {item_total_type}\n"
                f"{response_line}"
            ),
        )
        zf.writestr(
            "app/orders_router.py",
            (
                "from fastapi import APIRouter\n"
                "from app.models import OrderInput, OrderOut\n\n"
                "router = APIRouter(prefix='/orders', tags=['orders'])\n\n"
                "@router.get('/', response_model=OrderOut)\n"
                f"def list_orders({'required_tenant: str, ' if v2 else ''}limit: {'str' if v2 else 'int'} = 20{orders_filter}):\n"
                f"    {orders_doc}\n"
                "    return {}\n\n"
                "@router.post('/', response_model=OrderOut, status_code=201)\n"
                "def create_order(payload: OrderInput):\n"
                "    return {}\n"
            ),
        )
        zf.writestr(
            "app/main.py",
            (
                "from fastapi import FastAPI\n"
                "from app.orders_router import router as orders_router\n\n"
                "app = FastAPI(title='Commerce Fixture API', version='1.0.0')\n"
                "app.include_router(orders_router)\n\n"
                "@app.get('/health', tags=['system'])\n"
                "def health():\n"
                "    return {'ok': True}\n"
            ),
        )
    return buf.getvalue()


def test_phase6e_full_backend_lifecycle_fixture():
    extractor = RouteExtractor()
    v1_res = extractor.extract_from_zip(_build_fixture_zip(v2=False))
    v2_res = extractor.extract_from_zip(_build_fixture_zip(v2=True))

    assert len(v1_res.endpoints) == 3
    assert len(v2_res.endpoints) == 3

    v1_spec = OpenAPIGenerator(title="Commerce Fixture API", version="1.0.0").generate(v1_res)
    v2_spec = OpenAPIGenerator(title="Commerce Fixture API", version="1.1.0").generate(v2_res)

    validator = OpenAPISchemaValidator()
    assert validator.validate(v1_spec).is_valid is True
    assert validator.validate(v2_spec).is_valid is True

    diff_report = SpecDiffEngine().compare(v1_spec, v2_spec).model_dump()
    assert diff_report["summary"]["total_changes"] >= 1
    assert diff_report["summary"]["breaking_changes"] >= 1

    # Exporters: Postman (via HTTP route), Python SDK, Mock server syntax check
    postman_res = client.post("/api/export/postman", json={"spec": v2_spec})
    assert postman_res.status_code == 200
    assert postman_res.json()["info"]["name"] == "Commerce Fixture API"

    py_sdk = SDKGenerator().generate(v2_spec, language="python")
    for fname, code in py_sdk.items():
        if fname.endswith(".py"):
            ast.parse(code)

    mock_res = client.post("/api/export/mock-server", json={"spec": v2_spec})
    assert mock_res.status_code == 200
    ast.parse(mock_res.json()["code"])  # Generated mock server must be valid Python syntax

    # Safe PR comment preview (no live external write)
    preview_res = client.post(
        "/api/github/comment-preview",
        json={
            "owner": "acme",
            "repo": "commerce-api",
            "pr_number": 42,
            "revision": "rev-v2",
            "decisions": [
                {
                    "decision": "blocked",
                    "endpoint": "POST /orders/",
                    "severity": "breaking",
                    "one_line_impact": "Added required shipping_tier; Bearer secret_token_123 redacted",
                    "revision": "rev-v2",
                }
            ],
        },
    )
    assert preview_res.status_code == 200
    assert preview_res.json()["posted"] is False
    md = preview_res.json()["comment_markdown"]
    assert "not posted" in md.lower()
    assert "secret_token_123" not in md
