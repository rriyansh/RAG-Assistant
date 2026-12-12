"""Bound request bodies and isolate the company deployment surface before routing."""
from __future__ import annotations

import asyncio

from fastapi import HTTPException, Request
from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import JSONResponse

from src.api.companies import MAX_BODY, external_company_id, require_account, require_workspace_key
from src.api.company_auth import company_mode


class CompanySurface:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        path = scope["path"]
        company = path == "/v1/companies" or path.startswith("/v1/companies/")
        strict = company_mode()
        if not company and not strict:
            return await self.app(scope, receive, send)

        async def private_send(message):
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["Cache-Control"] = "no-store"
                headers["X-Content-Type-Options"] = "nosniff"
            await send(message)

        async def reject(status, detail, extra_headers=None):
            result = JSONResponse({"code": f"http_{status}", "message": detail}, status_code=status, headers=extra_headers)
            await result(scope, receive, private_send)

        if strict and not company and path not in {"/health", "/health/ready"}:
            return await reject(404, "This endpoint is not available in company mode")
        if strict and path in {"/health", "/health/ready"} and scope["method"] in {"GET", "HEAD"}:
            result = JSONResponse({"status": "ok", "mode": "company"})
            return await result(scope, receive, private_send)
        if company and scope["method"] not in {"OPTIONS", "HEAD"}:
            headers = Headers(scope=scope)
            request = Request(scope)
            try:
                workspace_id = external_company_id(path, scope["method"])
                if workspace_id is None:
                    request.state.company_subject = await require_account(request)
                else:
                    request.state.company_key_hash = await require_workspace_key(request, workspace_id)
            except HTTPException as exc:
                return await reject(exc.status_code, str(exc.detail), exc.headers)
            if scope["method"] in {"POST", "PUT", "PATCH"}:
                # Cap actual ASGI bytes as well as Content-Length so chunked requests
                # cannot make the multipart parser spool an unbounded upload.
                document_input = path.rstrip("/").endswith(("/documents", "/sources/text"))
                limit = MAX_BODY if scope["method"] == "POST" and document_input else 24_000
                stated = headers.get("content-length")
                if stated and (not stated.isascii() or not stated.isdecimal() or len(stated) > 12):
                    return await reject(400, "Invalid Content-Length")
                if stated and int(stated) > limit:
                    return await reject(413, "Request body is too large")
                body = bytearray()
                try:
                    async with asyncio.timeout(15):
                        while True:
                            frame = await receive()
                            if frame["type"] != "http.request":
                                return
                            payload = frame.get("body", b"")
                            if len(body) + len(payload) > limit:
                                return await reject(413, "Request body is too large")
                            body.extend(payload)
                            if not frame.get("more_body"):
                                break
                except TimeoutError:
                    return await reject(408, "Request body timed out")
                replayed = False

                async def bounded_receive():
                    nonlocal replayed
                    if replayed:
                        return await receive()
                    replayed = True
                    return {"type": "http.request", "body": bytes(body), "more_body": False}

                return await self.app(scope, bounded_receive, private_send)
        return await self.app(scope, receive, private_send)
