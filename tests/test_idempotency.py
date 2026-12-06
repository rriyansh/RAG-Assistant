import asyncio
from uuid import uuid4

import pytest
from fastapi import HTTPException
from pydantic import BaseModel

from src.api.idempotency import run_once


class Operation(BaseModel):
    value: str


def test_concurrent_duplicate_is_rejected_then_completed_response_is_replayed():
    async def scenario():
        key = uuid4().hex
        operation = Operation(value="original")
        started = asyncio.Event()
        release = asyncio.Event()
        calls = 0

        async def write():
            nonlocal calls
            calls += 1
            started.set()
            await release.wait()
            return {"ok": True}

        original = asyncio.create_task(run_once(key, operation, write))
        await started.wait()
        with pytest.raises(HTTPException) as pending:
            await run_once(key, operation, write)
        assert pending.value.status_code == 409
        release.set()
        assert await original == {"ok": True}
        assert await run_once(key, operation, write) == {"ok": True}
        with pytest.raises(HTTPException) as mismatch:
            await run_once(key, Operation(value="changed"), write)
        assert mismatch.value.status_code == 409
        assert calls == 1

    asyncio.run(scenario())


def test_failed_write_releases_reservation_for_retry():
    async def scenario():
        key = uuid4().hex
        operation = Operation(value="retry")

        async def fail():
            raise ValueError("failed")

        async def succeed():
            return {"ok": True}

        with pytest.raises(ValueError):
            await run_once(key, operation, fail)
        assert await run_once(key, operation, succeed) == {"ok": True}

    asyncio.run(scenario())


def test_cancelled_caller_does_not_release_inflight_write():
    async def scenario():
        key = uuid4().hex
        operation = Operation(value="cancel")
        started = asyncio.Event()
        release = asyncio.Event()
        finishing = asyncio.Event()

        async def write():
            started.set()
            await release.wait()
            finishing.set()
            return {"ok": True}

        original = asyncio.create_task(run_once(key, operation, write))
        await started.wait()
        original.cancel()
        with pytest.raises(asyncio.CancelledError):
            await original
        with pytest.raises(HTTPException) as pending:
            await run_once(key, operation, write)
        assert pending.value.status_code == 409
        release.set()
        await finishing.wait()
        assert await run_once(key, operation, write) == {"ok": True}

    asyncio.run(scenario())
