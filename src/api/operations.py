"""Passive, bounded operational readiness without provider or identity requests."""

from __future__ import annotations

import asyncio
import os
import sqlite3
import threading
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse

from src.api.companies import _provider_config
from src.api.company_auth import company_mode, validate_deployment
from src.utils.config import validate_startup_config

operations_router = APIRouter(prefix="/health", tags=["operations"])
_STORAGE_TIMEOUT = 0.35
_PROBE_TIMEOUT = 0.75
_PROBE_SLOTS = 2
_storage_slots = threading.BoundedSemaphore(_PROBE_SLOTS)
_storage_workers = ThreadPoolExecutor(max_workers=_PROBE_SLOTS, thread_name_prefix="storage-health")
_REQUIRED_TABLES = {"companies", "company_members", "company_documents", "company_chunks"}


def _check_company_storage() -> bool:
    # Do not create a missing datastore, initialize schema, or read tenant rows.
    # mode=rw checks the existing DB rather than quietly creating a new file.
    directory = Path(os.getenv("RESO_COMPANY_DATA_DIR", "data/company"))
    path = directory / "companies.sqlite3"
    if not path.is_file() or not os.access(directory, os.W_OK):
        return False
    try:
        uri = path.resolve(strict=True).as_uri() + "?mode=rw"
        with closing(sqlite3.connect(uri, uri=True, timeout=_STORAGE_TIMEOUT)) as db:
            # Get and release a reservation; perform no data or schema writes.
            db.execute("BEGIN IMMEDIATE")
            tables = {row[0] for row in db.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN "
                "('companies', 'company_members', 'company_documents', 'company_chunks')"
            )}
            db.rollback()
        return tables == _REQUIRED_TABLES
    except (OSError, RuntimeError, sqlite3.Error, ValueError):
        return False


async def _storage_ready() -> bool:
    # Do not queue unbounded tasks if a filesystem stalls beyond its SQLite timeout.
    # Release the slot when the real worker ends, even after a client timeout.
    if not _storage_slots.acquire(blocking=False):
        return False
    try:
        worker = _storage_workers.submit(_check_company_storage)
    except RuntimeError:
        _storage_slots.release()
        return False
    worker.add_done_callback(lambda _: _storage_slots.release())
    try:
        return await asyncio.wait_for(asyncio.wrap_future(worker), timeout=_PROBE_TIMEOUT)
    except (TimeoutError, OSError, sqlite3.Error):
        return False


async def passive_status() -> JSONResponse:
    """Expose fixed check IDs and results, not configuration values or exceptions."""
    strict = company_mode()
    checks = {"configuration": "ok"}
    try:
        validate_deployment()
        if not strict:
            validate_startup_config()
    except (RuntimeError, OSError, ValueError):
        checks["configuration"] = "unavailable"

    if strict:
        checks["storage"] = "ok" if await _storage_ready() else "unavailable"
        try:
            _provider_config()
            checks["model"] = "ok"
        except HTTPException:
            checks["model"] = "not_configured"

    ready = all(check == "ok" for check in checks.values())
    return JSONResponse(
        {
            "status": "ready" if ready else "not_ready",
            "mode": "company" if strict else "local",
            "checks": checks,
        },
        status_code=200 if ready else 503,
        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
    )


operations_router.add_api_route("/status", passive_status, methods=["GET", "HEAD"])
