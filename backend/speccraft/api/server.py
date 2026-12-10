"""FastAPI application server for SpecCraft AI.

Exposes REST API endpoints and handles CORS configuration for Vite React frontend.
"""

from __future__ import annotations

import asyncio
import os

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from starlette.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from speccraft.api.routes import api_router


def _build_allowed_origins() -> list[str]:
    defaults = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:8080",
        "https://speccraftai-frontend.onrender.com",
    ]
    env_raw = os.getenv("ALLOWED_ORIGINS", "")
    extra = [o.strip().rstrip("/") for o in env_raw.split(",") if o.strip()]
    return list(dict.fromkeys([*defaults, *extra]))


class BoundedBody:
    """Cap actual request bytes, including chunked uploads, before parsing."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] not in {"POST", "PUT", "PATCH"}:
            return await self.app(scope, receive, send)
        path = scope["path"].rstrip("/")
        limit = 11 * 1024 * 1024 if path == "/api/parse" else 4 * 1024 * 1024
        if path in {"/api/github/pr-review", "/api/github/comment-preview"} or path.startswith("/api/ai/"):
            limit = 256 * 1024
        data = bytearray()
        deadline = asyncio.get_running_loop().time() + 30
        while True:
            try:
                message = await asyncio.wait_for(receive(), deadline - asyncio.get_running_loop().time())
            except asyncio.TimeoutError:
                return await JSONResponse({"detail": "Request timed out."}, 408)(scope, receive, send)
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            if len(data) + len(chunk) > limit:
                return await JSONResponse({"detail": "Request too large."}, 413)(scope, receive, send)
            data.extend(chunk)
            if not message.get("more_body"):
                break

        body = bytes(data)

        async def replay():
            nonlocal body
            if body is None:
                return await receive()
            chunk, body = body, None
            return {"type": "http.request", "body": chunk, "more_body": False}

        await self.app(scope, replay, send)


def create_app() -> FastAPI:
    """Create and configure the SpecCraft AI FastAPI application instance."""
    app = FastAPI(
        title="SpecCraft AI API",
        version="0.1.0",
        description="Automated API documentation & OpenAPI 3.0 specification generator REST API.",
        docs_url="/docs",
        redoc_url="/redoc",
    )

    app.add_middleware(BoundedBody)

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request, exc):
        return JSONResponse({"detail": "Invalid request fields."}, status_code=422)

    # Configure CORS for local and deployed Render frontends (no credentials needed)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_build_allowed_origins(),
        allow_origin_regex=r"https://.*\.onrender\.com",
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Mount API routes under /api
    app.include_router(api_router, prefix="/api")

    @app.get("/", include_in_schema=False)
    async def root():
        return {
            "name": "SpecCraft AI API",
            "version": "0.1.0",
            "status": "online",
            "docs": "/docs",
            "endpoints": {
                "health": "/api/health",
                "parse": "/api/parse",
                "generate": "/api/generate",
                "validate": "/api/validate",
            },
        }

    return app


app = create_app()


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("speccraft.api.server:app", host="127.0.0.1", port=8000, reload=True)

