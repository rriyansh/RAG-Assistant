from __future__ import annotations

import asyncio
import json
import os
import tempfile
import logging
import time
import threading
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse

from src.agent.connectors import ConnectorError, connector_manager
from src.agent.loop import ToolNotSupportedError, run_agent
from src.agent.registry import registry
from src.api.schemas import (
    AskRequest,
    AskResponse,
    ConfigParamsUpdateRequest,
    ConfigUpdateRequest,
    ConnectorConnectRequest,
    ConnectorInfoSchema,
    ConnectorsListResponse,
    ConnectorToggleRequest,
    CustomConnectorCreateRequest,
    KeyDetectRequest,
    KeySetRequest,
    KeyTestRequest,
    MCPServerCreateRequest,
    PluginEnableRequest,
    PluginInfoSchema,
    PluginsListResponse,
    PromptEnhanceRequest,
    ThinkingGenerateRequest,
    ToolCallSchema,
    GitHubCommitRequest,
)
from src.api.rate_limit import rate_limit
from src.generation.generator import generate_answer
from src.llm.provider import ProviderResponseError
from src.llm.factory import (
    PROVIDER_DEFAULT_MODELS,
    ProviderConfigurationError,
    RUNTIME_ENTRY,
    create_llm,
    get_builtin_nvidia_key,
    provider_endpoint,
    provider_id,
    resolve_provider,
    runtime_config,
)
from src.retrieval.hybrid_retriever import hybrid_retrieve
from src.agent.mcp import MCPValidationError, mcp_manager
from src.utils.ttl_cache import TTLCache
from src.utils.workspace import api_mode, session_id, workspace_path

router = APIRouter()
logger = logging.getLogger(__name__)
_response_cache: TTLCache[AskResponse] = TTLCache(ttl_seconds=120)
_json_write_lock = threading.RLock()
_idempotency_results: TTLCache[dict[str, Any]] = TTLCache(ttl_seconds=86400)

def _idempotency_key(request: Request) -> str | None:
    key = request.headers.get("Idempotency-Key", "")
    if key and 1 <= len(key) <= 128:
        return f"{session_id.get()}:{api_mode.get()}:{key}"
    return None
KEYS_PATH = Path("data/keys.json")
CONFIG_PATH = Path("data/config.json")


def _read_json(path: Path) -> dict[str, Any]:
    path = workspace_path(path)
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _write_json(path: Path, payload: dict[str, Any]) -> None:
    path = workspace_path(path)
    with _json_write_lock:
        path.parent.mkdir(parents=True, exist_ok=True)
        descriptor, temporary_name = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
        try:
            os.fchmod(descriptor, 0o600)
            with os.fdopen(descriptor, "w", encoding="utf-8") as temporary_file:
                json.dump(payload, temporary_file, indent=2)
                temporary_file.flush()
                os.fsync(temporary_file.fileno())
            os.replace(temporary_name, path)
        except BaseException:
            try:
                os.close(descriptor)
            except OSError:
                pass
            Path(temporary_name).unlink(missing_ok=True)
            raise


def _detect_provider(api_key: str) -> str:
    k = api_key.strip()
    if k.startswith("nvapi-"):
        return "nvidia"
    if k.startswith("xai-"):
        return "grok"
    if k.startswith("gsk_"):
        return "groq"
    if k.startswith("AIza"):
        return "gemini"
    if k.startswith("sk-or-"):
        return "openrouter"
    if k.startswith("sk-ant-"):
        return "anthropic"
    if k.startswith("sk-ds-") or k.startswith("ds-"):
        return "deepseek"
    if k.startswith("sk-qwen-") or k.startswith("qwen-"):
        return "qwen"
    if k.startswith(("sk-proj-", "sk-svcacct-")):
        return "openai"
    if k.startswith("sk-"):
        return "openai"
    return "custom"


def _run_legacy(question: str, assistant_name: str) -> AskResponse:
    try:
        ret = hybrid_retrieve(question)
        chunks: list[Any] = (
            ret.get("results", ret.get("chunks", []))
            if isinstance(ret, dict)
            else (ret[0] if isinstance(ret, tuple) else list(ret or []))
        )
    except Exception as exc:
        logger.info("Optional retrieval unavailable error_type=%s", type(exc).__name__)
        chunks = []
    gen = generate_answer(question, chunks, assistant_name=assistant_name)
    ans = gen.get("answer", "") if isinstance(gen, dict) else str(gen)
    return AskResponse(
        answer=ans,
        sources=chunks if isinstance(chunks, list) else [],
        source_type="hybrid",
    )

async def _answer(req: AskRequest, manager: Any = connector_manager) -> AskResponse:
    llm = create_llm()
    direct = await asyncio.to_thread(llm.generate, req.question)
    if not direct.startswith("SEARCH_PUBLIC:"):
        return AskResponse(answer=direct)
    query = direct.split(":", 1)[1].strip()
    sources: list[dict[str, Any]] = []
    try:
        spec = manager.registry.get("web_search")
        if spec:
            sources = await asyncio.to_thread(spec.handler, query=query)
    except Exception:
        sources = []
    grounded = await asyncio.to_thread(llm.generate, f"Question: {req.question}\nPublic sources: {json.dumps(sources)}")
    return AskResponse(answer=grounded, sources=sources, source_type="web" if sources else "hybrid")


@router.get("/health")
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "tools": len(registry.list_public()),
        "free_nvidia_ready": bool(get_builtin_nvidia_key()),
    }

@router.get("/health/ready")
async def health_ready():
    async def check(name: str, operation):
        try:
            await asyncio.wait_for(asyncio.to_thread(operation), timeout=8)
            return {"status": "ok"}
        except Exception as exc:
            return {"status": "error", "message": f"{name} unavailable ({type(exc).__name__})"}

    from src.embeddings.vector_store import get_collection
    from src.embeddings.embedder import embed_query
    checks = {
        "chroma": await check("chroma", lambda: get_collection().count()),
        "embedding": await check("embedding", lambda: embed_query("readiness probe")),
        "provider": await check("provider", lambda: create_llm().generate("Reply OK", max_tokens=2)),
    }
    ready = all(item["status"] == "ok" for item in checks.values())
    from fastapi.responses import JSONResponse
    return JSONResponse(status_code=200 if ready else 503, content={"status": "ready" if ready else "not_ready", "dependencies": checks})


@router.post("/ask", response_model=AskResponse, dependencies=[Depends(rate_limit("ask"))])
async def ask(req: AskRequest) -> AskResponse:
    started = time.perf_counter()
    cache_key = f"{session_id.get()}:{api_mode.get()}:{req.assistant_name}:{req.question}"
    if not req.consent:
        cached = _response_cache.get(cache_key)
        if cached is not None:
            return cached
    if api_mode.get() == "chat":
        try:
            llm = create_llm()
            return AskResponse(answer=await asyncio.to_thread(llm.generate, req.question), source_type="model")
        except Exception as exc:
            raise HTTPException(502, _provider_message(exc, verification=False)) from exc
    if (
        os.getenv("AGENT_ENABLED", "true").lower() == "false"
        or not registry.list_for_llm()
    ):
        try:
            response = await asyncio.to_thread(_run_legacy, req.question, req.assistant_name)
        except Exception as exc:
            raise HTTPException(502, _provider_message(exc, verification=False)) from exc
        logger.info("llm_call tokens=%d latency_ms=%d estimated_cost=%.6f", len(response.answer.split()), int((time.perf_counter()-started)*1000), 0.0)
        _response_cache.set(cache_key, response)
        return response
    try:
        res = await run_agent(
            req.question, req.assistant_name, registry, consent=req.consent
        )
    except ToolNotSupportedError:
        try:
            return await asyncio.to_thread(_run_legacy, req.question, req.assistant_name)
        except Exception as exc:
            raise HTTPException(502, _provider_message(exc, verification=False)) from exc
    except Exception as exc:
        raise HTTPException(502, _provider_message(exc, verification=False)) from exc
    response = AskResponse(
        answer=res.get("answer", ""),
        sources=res.get("sources", []),
        source_type="agent",
        tool_calls=[ToolCallSchema(**tc) for tc in res.get("tool_calls", [])],
        pending_consent=res.get("pending_consent", []),
    )
    logger.info("llm_call tokens=%d latency_ms=%d estimated_cost=%.6f", len(response.answer.split()), int((time.perf_counter()-started)*1000), 0.0)
    if not req.consent and not response.pending_consent:
        _response_cache.set(cache_key, response)
    return response


@router.post("/ask/stream", dependencies=[Depends(rate_limit("ask"))])
async def stream_answer(req: AskRequest, request: Request) -> StreamingResponse:
    async def events():
        try:
            mode = api_mode.get()
            chunks: list[Any] = []
            prompt = req.question
            system_prompt = (
                f"You are {req.assistant_name}, a helpful AI assistant. "
                "Answer directly, accurately, and with useful detail. Use clean Markdown "
                "headings, lists, tables, and fenced code blocks when they improve readability."
            )
            if mode == "agent":
                retrieved = await asyncio.to_thread(hybrid_retrieve, req.question)
                chunks = (
                    retrieved.get("results", retrieved.get("chunks", []))
                    if isinstance(retrieved, dict)
                    else (retrieved[0] if isinstance(retrieved, tuple) else list(retrieved or []))
                )
                from src.generation.prompt_builder import build_rag_prompt

                prompt = build_rag_prompt(req.question, chunks)
                system_prompt = f"You are {req.assistant_name}, an accurate grounded assistant."
            llm = create_llm()
            iterator = llm.stream_generate(
                prompt,
                system_prompt=system_prompt,
            )
            sentinel = object()
            def next_token():
                return next(iterator, sentinel)
            delivered_text = False
            while True:
                if await request.is_disconnected():
                    close = getattr(iterator, "close", None)
                    if close:
                        close()
                    return
                token = await asyncio.to_thread(next_token)
                if token is sentinel:
                    break
                delivered_text = delivered_text or bool(token and token.strip())
                yield json.dumps({"type": "token", "content": token}) + "\n"
            if not delivered_text:
                raise ProviderResponseError("Empty text stream")
            yield json.dumps(
                {
                    "type": "done",
                    "citations": chunks,
                    "source_type": "hybrid" if mode == "agent" else "model",
                },
                default=str,
            ) + "\n"
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            status = getattr(exc, "status_code", None)
            message = _provider_message(exc, verification=False)
            logger.warning("stream request failed provider_status=%s error_type=%s", status, type(exc).__name__)
            yield json.dumps({"type": "error", "message": message}) + "\n"

    return StreamingResponse(events(), media_type="application/x-ndjson")


@router.get("/models", dependencies=[Depends(rate_limit("keys"))])
async def models() -> dict[str, Any]:
    try:
        client = create_llm()
        models = await asyncio.wait_for(asyncio.to_thread(client.list_models), 12)
        return {"models": models}
    except Exception:
        _, _, model = _runtime_display()
        return {"models": [model] if model else []}


@router.get("/connectors", response_model=ConnectorsListResponse, dependencies=[Depends(rate_limit("connectors"))])
async def get_connectors() -> ConnectorsListResponse:
    return ConnectorsListResponse(
        connectors=[
            ConnectorInfoSchema(**c) for c in connector_manager.list_connectors()
        ]
    )


@router.post("/connectors/connect", response_model=ConnectorInfoSchema, dependencies=[Depends(rate_limit("connectors"))])
async def post_connect(req: ConnectorConnectRequest, request: Request) -> ConnectorInfoSchema:
    key = _idempotency_key(request)
    if key and (cached := _idempotency_results.get(f"connect:{key}")):
        return ConnectorInfoSchema(**cached)
    try:
        result = ConnectorInfoSchema(
            **await asyncio.to_thread(
                connector_manager.connect, req.id, req.credentials
            )
        )
        if key:
            _idempotency_results.set(f"connect:{key}", result.model_dump())
        return result
    except ConnectorError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.post("/connectors/custom", response_model=ConnectorInfoSchema, dependencies=[Depends(rate_limit("connectors"))])
async def post_custom(req: CustomConnectorCreateRequest, request: Request) -> ConnectorInfoSchema:
    key = _idempotency_key(request)
    if key and (cached := _idempotency_results.get(f"custom:{key}")):
        return ConnectorInfoSchema(**cached)
    try:
        result = ConnectorInfoSchema(
            **await asyncio.to_thread(
                connector_manager.add_custom_connector,
                req.id,
                req.name,
                req.description,
                req.endpoint_url,
                req.method,
                req.api_key,
            )
        )
        if key:
            _idempotency_results.set(f"custom:{key}", result.model_dump())
        return result
    except ConnectorError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.post("/connectors/toggle", response_model=ConnectorInfoSchema, dependencies=[Depends(rate_limit("connectors"))])
async def post_toggle(req: ConnectorToggleRequest) -> ConnectorInfoSchema:
    try:
        return ConnectorInfoSchema(
            **connector_manager.set_enabled(req.id, req.enabled)
        )
    except ConnectorError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e


@router.delete("/connectors/{connector_id}", dependencies=[Depends(rate_limit("connectors"))])
async def del_connector(connector_id: str) -> dict[str, str]:
    connector_manager.disconnect(connector_id)
    return {"id": connector_id, "status": "disconnected"}

@router.post("/github/commit")
async def github_commit(req: GitHubCommitRequest, request: Request) -> dict[str, Any]:
    key = _idempotency_key(request)
    if not key:
        raise HTTPException(status_code=400, detail="Idempotency-Key header is required")
    if cached := _idempotency_results.get(f"github:{key}"):
        return cached
    spec = registry.get("github_commit_file")
    if spec is None or not spec.enabled:
        raise HTTPException(status_code=404, detail="GitHub commit connector is unavailable")
    result = await spec.handler(**req.args) if asyncio.iscoroutinefunction(spec.handler) else await asyncio.to_thread(spec.handler, **req.args)
    payload = result if isinstance(result, dict) else {"result": result}
    _idempotency_results.set(f"github:{key}", payload)
    return payload


@router.get("/plugins", response_model=PluginsListResponse)
async def get_plugins() -> PluginsListResponse:
    return PluginsListResponse(
        plugins=[PluginInfoSchema(**p) for p in registry.list_public()]
    )


@router.post("/plugins/enable")
async def enable_plugin(req: PluginEnableRequest) -> dict[str, Any]:
    registry.set_enabled(req.name, req.enabled)
    return {"name": req.name, "enabled": req.enabled}


@router.get("/mcp/servers")
async def list_mcp_servers() -> dict[str, Any]:
    return {"servers": mcp_manager.get_servers()}


@router.post("/mcp/servers", dependencies=[Depends(rate_limit("connectors"))])
async def add_mcp_server(req: MCPServerCreateRequest) -> dict[str, Any]:
    try:
        if req.transport == "http":
            return await mcp_manager.add_http_server(req.id, req.url, req.prefix)
        return await mcp_manager.add_stdio_server(
            req.id, req.command, req.args, req.prefix
        )
    except (MCPValidationError, RuntimeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.delete("/mcp/servers/{server_id}")
async def delete_mcp_server(server_id: str) -> dict[str, Any]:
    removed = await mcp_manager.remove_server(server_id)
    if not removed:
        raise HTTPException(status_code=404, detail="MCP server not found")
    return {"removed": True, "id": server_id}


def _write_key_state(keys: dict[str, Any]) -> None:
    _write_json(KEYS_PATH, keys)
    _response_cache.clear()


def _runtime_display() -> tuple[str, str, str]:
    cfg = runtime_config()
    try:
        provider, _, base, model, _ = resolve_provider()
        return provider, base, model
    except (ValueError, ProviderConfigurationError):
        provider = str(cfg.get("provider") or os.getenv("LLM_PROVIDER") or "nvidia")
        return provider, str(cfg.get("base_url") or ""), str(cfg.get("model") or PROVIDER_DEFAULT_MODELS.get(provider, ""))


def _safe_key(raw: str, provider: str) -> str:
    token = raw.strip()
    if not token and provider != "ollama":
        raise ValueError("Enter an API key for the selected provider.")
    if any(character.isspace() or ord(character) < 33 or ord(character) > 126 for character in token):
        raise ValueError("Enter the key as a single line without spaces.")
    return token


def _provider_message(exc: Exception, *, verification: bool) -> str:
    if isinstance(exc, ProviderConfigurationError):
        return str(exc)
    status = getattr(exc, "status_code", None)
    if status in {401, 403}:
        return "The provider rejected this key or denied model access. Check the key and its permissions."
    if status == 402:
        return "This provider requires credits or an enabled billing plan for the selected model."
    if status == 429:
        return "The provider rate limit or quota was reached. Wait or check the provider’s quota."
    if status in {404, 410}:
        return "The selected model or endpoint is unavailable. Check the model ID in your provider account."
    if status in {400, 405, 422}:
        return "The provider could not use this model. Check its exact ID and chat API compatibility."
    if isinstance(status, int) and status >= 500:
        return "The provider is temporarily unavailable. Try again shortly."
    if isinstance(exc, TimeoutError) or "timeout" in type(exc).__name__.lower():
        return "The provider didn’t respond in time. Check its status or try another available model."
    if isinstance(exc, ProviderResponseError):
        return "The provider connected but did not return a text reply. Check that the selected model supports chat."
    if verification:
        return "Couldn’t reach the provider from the backend. Check the endpoint and backend connection."
    return "The model request failed. Check the active provider and model in Settings."


@router.get("/keys", dependencies=[Depends(rate_limit("keys"))])
async def get_keys() -> dict[str, Any]:
    raw = _read_json(KEYS_PATH)
    provider, _, _ = _runtime_display()
    masked = {}
    for name, entry in raw.items():
        if name == RUNTIME_ENTRY or not isinstance(entry, dict):
            continue
        value = str(entry.get("api_key") or "")
        if value or name == "ollama":
            # Never echo a short credential in full or reveal its identifying prefix.
            label = f"•••• {value[-4:]}" if len(value) >= 12 else ("Configured" if value else "Local model")
            masked[name] = {"configured": True, "masked_key": label, "verified": bool(entry.get("verified"))}
    hosted_ready = bool(get_builtin_nvidia_key())
    if "nvidia" not in masked and hosted_ready:
        masked["nvidia"] = {"configured": True, "masked_key": "Hosted NVIDIA", "verified": False}
    return {"keys": masked, "active_provider": provider, "hosted_ready": hosted_ready}


@router.post("/keys/detect", dependencies=[Depends(rate_limit("keys"))])
async def detect_key(req: KeyDetectRequest) -> dict[str, str]:
    return {"provider": _detect_provider(req.api_key)}


def _save_provider(provider: str, secret: str, endpoint: str, model: str, *, activate: bool) -> None:
    # The active provider, mode-scoped model and key change together in one atomic file.
    # A failed verification never calls this function; prior settings stay intact.
    with _json_write_lock:
        keys = _read_json(KEYS_PATH)
        cfg = runtime_config()
        keys[provider] = {"api_key": secret, "base_url": endpoint, "model": model, "verified": activate}
        if activate:
            cfg.update(provider=provider, base_url=endpoint, model=model, hosted=False)
            keys[RUNTIME_ENTRY] = cfg
        _write_key_state(keys)


def _verify_text_model(provider: str, secret: str, endpoint: str, selected_model: str) -> str:
    from src.llm.provider import LLMProvider

    budget = 384 if provider == "kilo" or selected_model.startswith(("o1", "o3", "gpt-5")) else 64

    def client(model_id: str):
        return LLMProvider(api_key=secret, base_url=endpoint, model=model_id,
                           max_tokens=budget, timeout=7.0, retry_attempts=0)

    primary = client(selected_model)
    try:
        if not primary.generate("Reply with just OK.").strip():
            raise ProviderResponseError("Empty model verification response")
        return selected_model
    except Exception as failed:
        if getattr(failed, "status_code", None) not in {404, 410} or provider not in {"custom", "kilo", "openrouter"}:
            raise
        # Limit automatic rollover to chat-like models on the same verified endpoint.
        # For free gateways never fall back to a billable/unknown-priced model.
        options = primary.list_models()
        candidate = next((name for name in options if name != selected_model
                          and (("chat" in name.lower() or "instruct" in name.lower()) if provider == "custom"
                               else name.lower().endswith(":free"))), None)
        if not candidate:
            raise failed
        if not client(candidate).generate("Reply with just OK.").strip():
            raise ProviderResponseError("Empty model verification response")
        return candidate


@router.post("/keys/test", dependencies=[Depends(rate_limit("keys"))])
async def test_key(req: KeyTestRequest) -> dict[str, Any]:
    try:
        provider = provider_id(req.provider)
        secret = _safe_key(req.api_key, provider)
        endpoint = provider_endpoint(provider, req.base_url or "")
        model = (req.model or "").strip() or PROVIDER_DEFAULT_MODELS.get(provider, "")
        if not model:
            raise ValueError("Enter the exact model ID for your custom provider.")
    except ValueError as exc:
        return {"valid": False, "error": str(exc)}
    try:
        active_model = await asyncio.wait_for(asyncio.to_thread(_verify_text_model, provider, secret, endpoint, model), 24)
    except Exception as exc:
        # Never return upstream request data, URLs, payloads, or credentials.
        return {"valid": False, "error": _provider_message(exc, verification=True)}
    if req.activate:
        try:
            _save_provider(provider, secret, endpoint, active_model, activate=True)
        except OSError:
            return {"valid": False, "error": "The key verified, but this backend couldn’t save it. Check the backend data folder or volume permissions."}
    return {"valid": True, "provider": provider, "model": active_model}


@router.post("/keys/set", dependencies=[Depends(rate_limit("keys"))])
async def set_key(req: KeySetRequest) -> dict[str, Any]:
    try:
        provider = provider_id(req.provider)
        secret = _safe_key(req.api_key, provider)
        endpoint = provider_endpoint(provider, req.base_url or "") if provider != "custom" or req.base_url else ""
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    try:
        _save_provider(provider, secret, endpoint, (req.model or "").strip(), activate=False)
    except OSError as exc:
        raise HTTPException(503, "The backend couldn’t save the key. Check data folder permissions.") from exc
    return {"status": "ok"}


@router.delete("/keys/{provider}", dependencies=[Depends(rate_limit("keys"))])
async def del_key(provider: str) -> dict[str, str]:
    try:
        name = provider_id(provider)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    with _json_write_lock:
        keys = _read_json(KEYS_PATH)
        keys.pop(name, None)
        _write_key_state(keys)
    return {"status": "deleted"}


@router.get("/thinking/messages")
async def thinking_msgs() -> dict[str, list[str]]:
    return {"messages": ["Searching knowledge base...", "Synthesizing context..."]}


@router.post("/thinking/generate")
async def gen_thinking(req: ThinkingGenerateRequest) -> dict[str, list[str]]:
    return {"messages": ["Analyzing query...", "Gathering grounded sources..."]}


@router.post("/prompt/enhance")
async def enhance(req: PromptEnhanceRequest) -> dict[str, str]:
    try:
        llm = create_llm()
        out = await asyncio.to_thread(
            llm.generate, f"Improve this prompt concisely:\n{req.prompt}"
        )
        return {"enhanced_prompt": out or req.prompt}
    except Exception:
        return {"enhanced_prompt": req.prompt}


@router.get("/config")
async def get_cfg() -> dict[str, Any]:
    cfg = runtime_config()
    provider, base, model = _runtime_display()
    return {
        "provider": provider,
        "model": model,
        "base_url": base,
        "temperature": float(cfg.get("temperature", 0.3)),
        "max_tokens": int(cfg.get("max_tokens", 1024)),
        "top_p": float(cfg.get("top_p", 0.9)),
        "hosted": bool(cfg.get("hosted")),
    }


def _update_runtime(updates: dict[str, Any]) -> dict[str, Any]:
    with _json_write_lock:
        cfg = runtime_config()
        keys = _read_json(KEYS_PATH)
        requested = updates.get("provider")
        if requested:
            name = provider_id(requested)
            updates["provider"] = name
            if name != cfg.get("provider"):
                cfg.pop("base_url", None)
                cfg.pop("model", None)
                cfg["hosted"] = False
        cfg.update(updates)
        name = cfg.get("provider")
        if name:
            if cfg.get("hosted") and (name != "nvidia" or not get_builtin_nvidia_key()):
                raise ValueError("Hosted NVIDIA is not configured on this backend.")
            if cfg.get("base_url"):
                cfg["base_url"] = provider_endpoint(name, cfg["base_url"])
        keys[RUNTIME_ENTRY] = cfg
        _write_key_state(keys)
        return cfg


@router.post("/config")
async def set_cfg(req: ConfigUpdateRequest) -> dict[str, Any]:
    try:
        cfg = _update_runtime(req.model_dump(exclude_none=True))
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return {"status": "ok", "config": cfg}


@router.post("/config/params")
async def set_params(req: ConfigParamsUpdateRequest) -> dict[str, Any]:
    try:
        _update_runtime(req.model_dump(exclude_none=True))
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return {"status": "ok"}
