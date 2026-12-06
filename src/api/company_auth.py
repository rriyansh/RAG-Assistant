"""Authentication and configuration for the isolated company API."""
from __future__ import annotations

import asyncio
import os
from urllib.parse import urlsplit
from uuid import UUID

import httpx
from fastapi import HTTPException, Request


def company_mode() -> bool:
    return os.getenv("RESO_DEPLOYMENT_MODE", "local").strip().lower() == "company"


def _auth_config() -> tuple[str, str]:
    url = os.getenv("RESO_SUPABASE_URL", "").strip().rstrip("/")
    key = os.getenv("RESO_SUPABASE_ANON_KEY", "").strip()
    try:
        parsed = urlsplit(url)
        valid = (
            parsed.scheme == "https"
            and parsed.hostname
            and (parsed.port is None or parsed.port == 443)
            and not any((parsed.path, parsed.query, parsed.fragment, parsed.username, parsed.password))
        )
    except ValueError:
        valid = False
    if not valid or not key:
        raise RuntimeError("Configure RESO_SUPABASE_URL (HTTPS) and RESO_SUPABASE_ANON_KEY")
    return url, key


def validate_deployment() -> None:
    mode = os.getenv("RESO_DEPLOYMENT_MODE", "local").strip().lower()
    if mode not in {"local", "company"}:
        raise RuntimeError("RESO_DEPLOYMENT_MODE must be local or company")
    if mode == "company":
        _auth_config()
        origins = [value.strip() for value in os.getenv("CORS_ALLOWED_ORIGINS", "").split(",") if value.strip()]
        try:
            parsed_origins = [urlsplit(value) for value in origins]
            allowed = origins and all(
                parsed.hostname
                and "*" not in raw
                and not any((parsed.path, parsed.query, parsed.fragment, parsed.username, parsed.password))
                and (parsed.scheme == "https" or (parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1", "::1"}))
                and (parsed.port is None or 0 < parsed.port <= 65535)
                for raw, parsed in zip(origins, parsed_origins)
            )
        except ValueError:
            allowed = False
        if not allowed:
            raise RuntimeError("Company mode requires explicit HTTPS CORS origins; HTTP is allowed only for loopback development")


def canonical_subject(value: str) -> str:
    try:
        return str(UUID(value))
    except (ValueError, TypeError, AttributeError) as exc:
        raise ValueError("Expected an account UUID") from exc


async def authenticated_subject(request: Request) -> str:
    """Only trust an account identifier returned by the configured identity service."""
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token or len(token) > 8192 or any(c.isspace() for c in token):
        raise HTTPException(401, "Sign in to continue", headers={"WWW-Authenticate": "Bearer"})
    try:
        url, key = _auth_config()
    except RuntimeError as exc:
        raise HTTPException(503, "Company sign-in is not configured") from exc
    try:
        async with asyncio.timeout(6):
            async with httpx.AsyncClient(timeout=5, follow_redirects=False, trust_env=False) as client:
                response = await client.get(
                    f"{url}/auth/v1/user", headers={"apikey": key, "Authorization": f"Bearer {token}"}
                )
    except (httpx.HTTPError, TimeoutError) as exc:
        raise HTTPException(503, "Company sign-in is temporarily unavailable") from exc
    if response.status_code in {400, 401, 403, 404, 422}:
        raise HTTPException(401, "Your sign-in session is not valid", headers={"WWW-Authenticate": "Bearer"})
    if response.status_code != 200:
        raise HTTPException(503, "Company sign-in is temporarily unavailable")
    try:
        account = response.json()
        if account.get("is_anonymous") or (account.get("app_metadata") or {}).get("provider") == "anonymous":
            raise ValueError("Anonymous accounts are not permitted")
        if not isinstance(account.get("email"), str) or not account["email"].strip() or not account.get("email_confirmed_at"):
            raise ValueError("The account email must be confirmed")
        return canonical_subject(account["id"])
    except (ValueError, TypeError, KeyError, AttributeError) as exc:
        raise HTTPException(401, "A registered account with a confirmed email is required") from exc
