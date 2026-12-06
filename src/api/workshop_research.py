"""Explicit public-query research. Workshop drafts never enter this endpoint."""
from __future__ import annotations

import asyncio
import json
import threading
import time
from collections import OrderedDict, deque
from concurrent.futures import ThreadPoolExecutor
from ipaddress import ip_address
from urllib.parse import urlsplit, urlunsplit

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

from src.retrieval.web_search import web_search
from src.utils.config import get_settings

router = APIRouter(prefix="/workshop", tags=["workshop research"])
_slots = threading.BoundedSemaphore(4)
_executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="public-research")
_limits: OrderedDict[str, deque[float]] = OrderedDict()
_guard = threading.Lock()


def _admit(identity: str) -> None:
    now = time.monotonic()
    with _guard:
        while _limits and next(iter(_limits.values()))[-1] <= now - 60:
            _limits.popitem(last=False)
        if identity not in _limits and len(_limits) >= 512:
            raise HTTPException(429, "Research is busy. Try again shortly.")
        bucket = _limits.setdefault(identity, deque())
        while bucket and bucket[0] <= now - 60:
            bucket.popleft()
        if len(bucket) >= 12:
            raise HTTPException(429, "Search limit reached. Try again in a minute.")
        bucket.append(now)
        _limits.move_to_end(identity)


def _safe_url(value: str) -> str | None:
    if not isinstance(value, str) or len(value) > 900 or any(ord(ch) < 33 for ch in value):
        return None
    try:
        parsed = urlsplit(value)
        hostname = (parsed.hostname or "").rstrip(".").lower()
        if (
            parsed.scheme != "https" or "." not in hostname or parsed.username or parsed.password
            or parsed.port not in (None, 443) or hostname.endswith((".localhost", ".internal", ".local"))
            or "\\" in value
        ):
            return None
        try:
            if not ip_address(hostname).is_global:
                return None
        except ValueError:
            # Reject non-canonical numeric host forms that browsers may reinterpret.
            if not any(ch.isalpha() for ch in hostname.rsplit(".", 1)[-1]):
                return None
        return urlunsplit((parsed.scheme, parsed.netloc, parsed.path, parsed.query, ""))
    except ValueError:
        return None


def _results(query: str) -> list[dict[str, str]]:
    cleaned: list[dict[str, str]] = []
    seen: set[str] = set()
    for row in web_search(query, max_results=8):
        url = _safe_url(row.url)
        if not url or url in seen or not isinstance(row.title, str) or not row.title.strip():
            continue
        seen.add(url)
        cleaned.append({"title": row.title.strip()[:140], "url": url,
                        "snippet": row.snippet.strip()[:320] if isinstance(row.snippet, str) else ""})
        if len(cleaned) == 6:
            break
    return cleaned


async def _query(request: Request) -> str:
    if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "application/json":
        raise HTTPException(415, "Expected a JSON search query.")
    body = bytearray()
    try:
        async with asyncio.timeout(6):
            async for chunk in request.stream():
                if len(body) + len(chunk) > 2048:
                    raise HTTPException(413, "Search query is too large.")
                body.extend(chunk)
    except TimeoutError as exc:
        raise HTTPException(408, "Search request timed out.") from exc
    try:
        value = json.loads(body)
        if not isinstance(value, dict) or set(value) != {"query"} or not isinstance(value["query"], str):
            raise ValueError
        query = " ".join(value["query"].split())
        if not 2 <= len(query) <= 180 or not query.isprintable():
            raise ValueError
    except (ValueError, UnicodeError) as exc:
        raise HTTPException(422, "Enter a public search query of 2 to 180 characters.") from exc
    return query


@router.post("/research")
async def research(request: Request):
    """Accept one standalone public query; do not use chat, files, or a workspace profile."""
    if not get_settings().web_search_enabled:
        raise HTTPException(503, "Public web search is disabled on this deployment.")
    query = await _query(request)
    _admit(request.client.host if request.client else "unknown")
    if not _slots.acquire(blocking=False):
        raise HTTPException(429, "Research is busy. Try again shortly.")
    try:
        pending = _executor.submit(_results, query)
    except RuntimeError as exc:
        _slots.release()
        raise HTTPException(503, "Search is temporarily unavailable.") from exc
    pending.add_done_callback(lambda _: _slots.release())
    try:
        results = await asyncio.wait_for(asyncio.wrap_future(pending), timeout=12)
    except (TimeoutError, ValueError, OSError, RuntimeError) as exc:
        raise HTTPException(502, "Search is temporarily unavailable.") from exc
    return JSONResponse({"results": results}, headers={"Cache-Control": "no-store"})
