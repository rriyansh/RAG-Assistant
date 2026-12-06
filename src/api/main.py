# src/api/main.py
from __future__ import annotations

import logging
import base64
import hashlib
import hmac
import json
import re
import secrets
import time
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI, Request, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
import uuid
from fastapi.middleware.cors import CORSMiddleware

from src.agent import register_internal_plugins
from src.agent.connectors import connector_manager
from src.agent.mcp import mcp_manager
from src.api.assistant_studio import router as assistant_studio_router
from src.api.companies import company_router
from src.api.company_auth import company_mode, validate_deployment
from src.api.company_middleware import CompanySurface
from src.api.operations import operations_router
from src.api.routes import router
from src.api.workshop_research import router as workshop_research_router
from src.utils.config import validate_startup_config
from src.utils.logger import configure_logging
from src.utils.workspace import api_mode, session_id

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    validate_deployment()
    if company_mode():
        from src.api.company_store import database
        with database() as db:
            db.execute("SELECT 1")
        # Legacy tools, local corpora and credentials are not part of this deployment.
        yield
        return
    configure_logging()
    validate_startup_config()
    logger.info("Initializing RAG Assistant internal tools and service connectors...")
    register_internal_plugins()
    await connector_manager.startup()
    await mcp_manager.startup()
    try:
        yield
    finally:
        logger.info("Shutting down connectors...")
        await mcp_manager.shutdown()
        await connector_manager.shutdown()


app = FastAPI(
    title="RAG Assistant API",
    description="Hybrid RAG & Service Connector Agent Assistant Backend",
    version="2.1.0",
    lifespan=lifespan,
)

def _signed_session() -> str:
    settings = validate_startup_config()
    data = {"exp": int(time.time()) + settings.session_ttl_seconds, "sid": secrets.token_urlsafe(24)}
    payload = base64.urlsafe_b64encode(json.dumps(data).encode()).decode().rstrip("=")
    signature = hmac.new(settings.session_signing_secret.encode(), payload.encode(), hashlib.sha256).hexdigest()
    return f"{payload}.{signature}"

@app.middleware("http")
async def bind_workspace(request: Request, call_next):
    supplied_id = request.headers.get("X-Request-ID", "")
    request_id = supplied_id if re.fullmatch(r"[A-Za-z0-9._-]{1,96}", supplied_id) else str(uuid.uuid4())
    request.state.request_id = request_id
    if company_mode() or request.url.path in {"/health/status", "/v1/companies"} or request.url.path.startswith("/v1/companies/"):
        response = await call_next(request)
        response.headers["X-Request-ID"] = request_id
        return response
    token = request.cookies.get("reso_session", "")
    new_session = ""
    valid = False
    if re.fullmatch(r"[A-Za-z0-9_-]{1,512}\.[0-9a-f]{64}", token):
        payload, signature = token.rsplit(".", 1)
        settings = validate_startup_config()
        expected = hmac.new(settings.session_signing_secret.encode(), payload.encode(), hashlib.sha256).hexdigest()
        try:
            data = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
            valid = (
                hmac.compare_digest(signature, expected)
                and type(data["exp"]) is int
                and data["exp"] > time.time()
                and isinstance(data["sid"], str)
                and bool(re.fullmatch(r"[A-Za-z0-9_-]{32}", data["sid"]))
            )
        except (ValueError, KeyError, TypeError):
            valid = False
    device_token = request.headers.get("X-Reso-Session", "")
    if re.fullmatch(r"[A-Za-z0-9_-]{16,128}", device_token):
        workspace = hmac.new(validate_startup_config().session_signing_secret.encode(), device_token.encode(), hashlib.sha256).hexdigest()[:32]
    elif valid:
        workspace = hashlib.sha256(token.encode()).hexdigest()[:32]
    else:
        new_session = _signed_session()
        workspace = hashlib.sha256(new_session.encode()).hexdigest()[:32]
    workspace_token = session_id.set(workspace)
    mode_token = api_mode.set("chat" if request.headers.get("X-Reso-Mode") == "chat" else "agent")
    try:
        response = await call_next(request)
    finally:
        session_id.reset(workspace_token)
        api_mode.reset(mode_token)
    if not valid:
        response.set_cookie("reso_session", new_session or _signed_session(), httponly=True, secure=request.url.scheme == "https", samesite="lax", max_age=validate_startup_config().session_ttl_seconds)
    response.headers["X-Request-ID"] = request_id
    return response

@app.exception_handler(HTTPException)
async def http_error(request: Request, exc: HTTPException):
    return JSONResponse(status_code=exc.status_code, content={"code": f"http_{exc.status_code}", "message": str(exc.detail), "request_id": getattr(request.state, "request_id", "")}, headers=exc.headers)

@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    return JSONResponse(status_code=422, content={"code": "validation_error", "message": "Request validation failed", "request_id": getattr(request.state, "request_id", "")})

@app.exception_handler(Exception)
async def unhandled_error(request: Request, exc: Exception):
    logger.exception("Unhandled request error request_id=%s", getattr(request.state, "request_id", ""))
    return JSONResponse(status_code=500, content={"code": "internal_error", "message": "Internal server error", "request_id": getattr(request.state, "request_id", "")})

app.add_middleware(CompanySurface)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in __import__("os").getenv("CORS_ALLOWED_ORIGINS", "http://localhost:3000,http://localhost,https://localhost,capacitor://localhost").split(",") if origin.strip()],
    allow_credentials=not company_mode(),
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"] if company_mode() else ["*"],
    allow_headers=["Accept", "Authorization", "Content-Type"] if company_mode() else ["*"],
)

app.include_router(operations_router)
app.include_router(router)
app.include_router(company_router)
app.include_router(assistant_studio_router)

app.include_router(workshop_research_router)
