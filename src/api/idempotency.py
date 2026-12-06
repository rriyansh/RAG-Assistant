from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import secrets
import threading
from collections.abc import Awaitable, Callable
from typing import Any

from fastapi import HTTPException
from pydantic import BaseModel

from src.utils.ttl_cache import TTLCache

_fingerprint_key = secrets.token_bytes(32)
_lock = threading.Lock()
_inflight: set[str] = set()
_tasks: set[asyncio.Task[Any]] = set()
_results: TTLCache[tuple[bytes, dict[str, Any]]] = TTLCache(ttl_seconds=86400)


async def run_once(
    key: str | None, request: BaseModel, action: Callable[[], Awaitable[dict[str, Any]]]
) -> dict[str, Any]:
    if key is None:
        return await action()
    body = json.dumps(request.model_dump(mode="json"), sort_keys=True, separators=(",", ":")).encode()
    fingerprint = hmac.digest(_fingerprint_key, body, hashlib.sha256)

    async def execute() -> dict[str, Any]:
        try:
            result = await action()
            with _lock:
                _results.set(key, (fingerprint, result))
            return result
        finally:
            with _lock:
                _inflight.discard(key)

    def completed(task: asyncio.Task[Any]) -> None:
        with _lock:
            _tasks.discard(task)
        if not task.cancelled():
            task.exception()

    with _lock:
        if cached := _results.get(key):
            if not hmac.compare_digest(fingerprint, cached[0]):
                raise HTTPException(409, "Idempotency key was already used for a different request.")
            return cached[1]
        if key in _inflight:
            raise HTTPException(409, "This request is already in progress.", headers={"Retry-After": "1"})
        if len(_inflight) >= 128:
            raise HTTPException(503, "Too many writes in progress. Retry later.", headers={"Retry-After": "1"})
        _inflight.add(key)
    # Keep the write reserved until it completes, even if the requester disconnects.
    task = asyncio.create_task(execute())
    with _lock:
        _tasks.add(task)
    task.add_done_callback(completed)
    return await asyncio.shield(task)
