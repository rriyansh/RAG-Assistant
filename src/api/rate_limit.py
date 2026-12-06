from __future__ import annotations

import math
import threading
import time
from collections import OrderedDict, deque
from collections.abc import Callable
from functools import lru_cache

from fastapi import HTTPException, Request

from src.utils.config import get_settings
from src.utils.workspace import session_id


def _limited(retry_after: float) -> HTTPException:
    return HTTPException(
        429,
        "Request limit reached. Retry later.",
        headers={"Retry-After": str(max(1, math.ceil(retry_after)))},
    )


class InMemoryRateLimiter:
    def __init__(self, limit: int, window_seconds: int, *, max_identities: int = 4096):
        self.limit = limit
        self.window_seconds = window_seconds
        self.max_identities = max_identities
        self._events: OrderedDict[str, deque[float]] = OrderedDict()
        self._lock = threading.Lock()
        self._clock = time.monotonic

    def check(self, identity: str) -> None:
        self.check_all({identity: self.limit})

    def check_all(self, limits: dict[str, int]) -> None:
        with self._lock:
            now = self._clock()
            cutoff = now - self.window_seconds
            # Accepted requests move their bucket to the end, so expired
            # identities can be removed without scanning active ones.
            while self._events:
                oldest = next(iter(self._events.values()))
                if oldest[-1] > cutoff:
                    break
                self._events.popitem(last=False)

            for identity, limit in limits.items():
                bucket = self._events.get(identity)
                if bucket is None:
                    continue
                while bucket and bucket[0] <= cutoff:
                    bucket.popleft()
                if len(bucket) >= limit:
                    raise _limited(bucket[0] - cutoff)

            new_identities = sum(identity not in self._events for identity in limits)
            if len(self._events) + new_identities > self.max_identities:
                # Don't evict live buckets: saturation must not reset quotas.
                oldest = next(iter(self._events.values()), None)
                raise _limited(oldest[-1] - cutoff if oldest else self.window_seconds)

            for identity in limits:
                self._events.setdefault(identity, deque()).append(now)
                self._events.move_to_end(identity)


@lru_cache(maxsize=16)
def _scope_limiter(scope: str, limit: int, window_seconds: int) -> InMemoryRateLimiter:
    return InMemoryRateLimiter(limit, window_seconds)


def rate_limit(scope: str) -> Callable[[Request], object]:
    async def check(request: Request) -> None:
        settings = get_settings()
        limit = settings.request_rate_limit
        peer = request.client.host if request.client else "unknown"
        workspace = session_id.get()
        # Use the peer supplied by the ASGI server, not raw forwarded headers.
        # Allow a small shared budget for people behind the same NAT or proxy.
        quotas = {f"peer:{peer}": limit * 4}
        if workspace:
            quotas[f"workspace:{workspace}"] = limit
        _scope_limiter(scope, limit, settings.request_rate_window_seconds).check_all(quotas)

    return check
