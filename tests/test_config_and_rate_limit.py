import pytest
from fastapi import HTTPException
from src.api.rate_limit import InMemoryRateLimiter
from src.utils.config import Settings

def test_invalid_chunk_overlap_fails_fast():
    with pytest.raises(ValueError):
        Settings(chunk_size=100, chunk_overlap=100)

def test_rate_limiter_returns_retry_after():
    limiter = InMemoryRateLimiter(limit=1, window_seconds=60)
    limiter.check("client")
    with pytest.raises(HTTPException) as exc:
        limiter.check("client")
    assert exc.value.status_code == 429
    assert "Retry-After" in exc.value.headers


def test_rate_limiter_applies_workspace_and_peer_quotas_atomically():
    limiter = InMemoryRateLimiter(limit=1, window_seconds=60)
    limiter.check_all({"workspace:a": 1, "peer:a": 2})
    with pytest.raises(HTTPException) as blocked:
        limiter.check_all({"workspace:a": 1, "peer:a": 2})
    assert blocked.value.status_code == 429
    limiter.check_all({"workspace:b": 1, "peer:a": 2})
    with pytest.raises(HTTPException):
        limiter.check_all({"workspace:c": 1, "peer:a": 2})
    limiter.check_all({"workspace:c": 1, "peer:b": 2})


def test_rate_limiter_reclaims_expired_buckets_without_evicting_live_quotas():
    limiter = InMemoryRateLimiter(limit=1, window_seconds=10, max_identities=2)
    now = 10.0
    limiter._clock = lambda: now
    limiter.check("a")
    now = 12.0
    limiter.check("b")
    with pytest.raises(HTTPException) as saturated:
        limiter.check("c")
    assert saturated.value.headers == {"Retry-After": "8"}
    with pytest.raises(HTTPException):
        limiter.check("a")
    now = 20.0
    limiter.check("c")
    assert list(limiter._events) == ["b", "c"]
