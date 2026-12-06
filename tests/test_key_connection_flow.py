"""Real ASGI routes and SDK response handling with an offline provider transport."""
from __future__ import annotations

import json
from collections import defaultdict

import httpx
import pytest
from fastapi.testclient import TestClient
from openai import OpenAI

from src.api import routes
from src.api.main import app


@pytest.fixture
def key_flow(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(routes, "hybrid_retrieve", lambda _question: {"results": []})
    monkeypatch.setenv("NVIDIA_API_KEY", "fixture-hosted-nvidia-key")
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    upstream = []
    failures = defaultdict(dict)

    def chat_response(request):
        secret = request.headers["Authorization"].removeprefix("Bearer ")
        payload = json.loads(request.content)
        host = request.url.host
        upstream.append((host, payload["model"], secret, payload.get("stream", False)))
        if status := failures[host].get(secret):
            return httpx.Response(status, json={"error": {"message": f"unsafe upstream body {secret}", "type": "auth"}})
        if payload.get("stream"):
            token = {"id":"test","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":f"Answer from {host}"}}]}
            return httpx.Response(200, headers={"content-type":"text/event-stream"},
                                  content=f"data: {json.dumps(token)}\n\ndata: [DONE]\n\n")
        return httpx.Response(200, json={"id":"test","object":"chat.completion",
            "choices":[{"index":0,"message":{"role":"assistant","content":f"Answer from {host}"},"finish_reason":"stop"}]})

    def sdk(**kwargs):
        # Leave the real SDK serializer, authorization header assembly, and stream decoder in place.
        original = kwargs.pop("http_client")
        original.close()
        return OpenAI(**kwargs, http_client=httpx.Client(transport=httpx.MockTransport(chat_response),follow_redirects=False))

    monkeypatch.setattr("src.llm.provider.OpenAI", sdk)
    return upstream, failures, tmp_path


def _headers(mode: str, session: str = "r") -> dict[str, str]:
    return {"X-Reso-Session": session * 32, "X-Reso-Mode": mode}


def _connect(client: TestClient, mode: str, provider: str, api_key: str, **options):
    return client.post("/keys/test", headers=_headers(mode), json={
        "provider":provider, "api_key":api_key, "activate":True, **options,
    })


def test_verify_reload_and_answer_use_pinned_provider_per_mode(key_flow):
    upstream, _, root = key_flow
    chat, agent = _headers("chat"), _headers("agent")
    with TestClient(app) as client:
        assert _connect(client,"chat","openai","fake-chat-credential").json()["valid"]
        assert _connect(client,"agent","groq","fake-agent-credential").json()["valid"]
    # A second app client simulates browser reload without discarding its workspace identifier.
    with TestClient(app) as client:
        state = client.get("/keys",headers=chat).json()
        assert state["active_provider"] == "openai" and state["hosted_ready"]
        assert state["keys"]["openai"]["verified"]
        assert "fake-chat-credential" not in json.dumps(state)
        assert client.get("/config",headers=agent).json()["model"] == "llama-3.3-70b-versatile"
        assert "openai" not in client.get("/keys",headers=_headers("chat","s")).json()["keys"]
        response = client.post("/ask/stream",headers=chat,json={"question":"Test a streamed response"})
        events = [json.loads(line) for line in response.text.splitlines()]
        assert [event["type"] for event in events] == ["token","done"]
        assert events[0]["content"] == "Answer from api.openai.com"
        result = client.post("/ask",headers=agent,json={"question":"Test a tool-aware agent response"})
        assert result.status_code == 200 and result.json()["answer"] == "Answer from api.groq.com"
    assert upstream == [
        ("api.openai.com","gpt-4o-mini","fake-chat-credential",False),
        ("api.groq.com","llama-3.3-70b-versatile","fake-agent-credential",False),
        ("api.openai.com","gpt-4o-mini","fake-chat-credential",True),
        ("api.groq.com","llama-3.3-70b-versatile","fake-agent-credential",False),
    ]
    files = list((root / "data" / "sessions").glob("*/*keys.json"))
    assert len(files) == 2 and all(path.stat().st_mode & 0o777 == 0o600 for path in files)


def test_failed_verification_preserves_working_key_and_explains_quota(key_flow):
    upstream,failures,_ = key_flow
    with TestClient(app) as client:
        assert _connect(client,"chat","openai","still-working-secret").json()["valid"]
        failures["api.openai.com"]["failed-verify-secret"] = 429
        rejected = _connect(client,"chat","openai","failed-verify-secret").json()
        assert rejected["valid"] is False and "quota" in rejected["error"]
        assert "failed-verify-secret" not in json.dumps(rejected)
        answer = client.post("/ask",headers=_headers("chat"),json={"question":"Are you still connected?"})
        assert answer.json()["answer"] == "Answer from api.openai.com"
        assert upstream[-1][2] == "still-working-secret"
        assert sum(row[2] == "failed-verify-secret" for row in upstream) == 1


def test_named_provider_cannot_send_key_to_another_destination(key_flow):
    upstream,_,_ = key_flow
    with TestClient(app) as client:
        bad = _connect(client,"chat","openai","private-key",base_url="https://other-provider.example/v1")
        assert not bad.json()["valid"] and "No key was sent" in bad.json()["error"]
        assert not upstream
        settings = client.post("/config",headers=_headers("chat"),json={
            "provider":"openai","base_url":"https://other-provider.example/v1",
        })
        assert settings.status_code == 422
        assert not upstream


def test_explicit_provider_after_deletion_does_not_misroute_hosted_key(key_flow):
    upstream,_,_ = key_flow
    with TestClient(app) as client:
        assert _connect(client,"chat","gemini","simulated-gemini-key").json()["valid"]
        assert client.delete("/keys/gemini",headers=_headers("chat")).status_code == 200
        upstream.clear()
        response = client.post("/ask",headers=_headers("chat"),json={"question":"Should I get a result?"})
        assert response.status_code == 502
        assert "No API key is configured for this mode." in response.json()["message"]
        assert not upstream
        enabled = client.post("/config",headers=_headers("chat"),json={"provider":"nvidia","hosted":True})
        assert enabled.status_code == 200
        answer = client.post("/ask",headers=_headers("chat"),json={"question":"Try hosted connection"})
        assert answer.status_code == 200 and "nvidia.com" in answer.json()["answer"]
        assert upstream[-1][0:1] == ("integrate.api.nvidia.com",)


def test_documented_dotenv_kilo_provider_connects_without_process_key(monkeypatch, tmp_path):
    from src.llm import factory
    from src.utils.config import get_settings

    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("KILO_API_KEY", raising=False)
    monkeypatch.delenv("LLM_PROVIDER", raising=False)
    monkeypatch.delenv("KILO_MODEL", raising=False)
    get_settings.cache_clear()
    (tmp_path / ".env").write_text(
        "LLM_PROVIDER=kilo\nKILO_API_KEY=offline-fixture-key\nKILO_MODEL=test-model:free\n",
        encoding="utf-8",
    )
    try:
        provider, secret, endpoint, model, _ = factory.resolve_provider()
        assert (provider,secret,endpoint,model) == (
            "kilo","offline-fixture-key","https://ai-gateway.kilo.ai/api/v1","test-model:free")
        assert get_settings().llm_provider == "kilo"
    finally:
        get_settings.cache_clear()


def test_openai_newer_reasoning_models_use_compatible_parameters(monkeypatch):
    captured = {}
    from src.llm import provider
    monkeypatch.setattr(provider, "OpenAI", lambda **kw: type("SDK", (), {})())
    llm = provider.LLMProvider("offline-fixture","https://api.openai.com/v1","gpt-5-test")
    def completion(**kwargs):
        captured.update(kwargs)
        from types import SimpleNamespace
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content="ok"))])
    from types import SimpleNamespace
    llm.client.chat = SimpleNamespace(completions=SimpleNamespace(create=completion))
    assert llm.generate("test") == "ok"
    assert captured["max_completion_tokens"] == 1024
    assert not (captured.keys() & {"max_tokens","temperature","top_p"})
    llm.client = None
