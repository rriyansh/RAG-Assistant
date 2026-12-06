import asyncio
from unittest.mock import Mock, patch
from fastapi.testclient import TestClient
from src.api.main import app
from src.agent.loop import run_agent

def test_stream_emits_multiple_events():
    provider = Mock()
    provider.stream_generate.return_value = iter(["one", " two"])
    with patch("src.api.routes.create_llm", return_value=provider), patch("src.api.routes.hybrid_retrieve", return_value=[]):
        with TestClient(app) as client, client.stream("POST", "/ask/stream", json={"question":"hello"}) as response:
            lines = list(response.iter_lines())
    assert response.status_code == 200
    assert len(lines) >= 3

def test_chat_stream_uses_active_model_without_retrieval():
    provider = Mock()
    provider.stream_generate.return_value = iter(["direct", " answer"])
    with patch("src.api.routes.create_llm", return_value=provider), patch("src.api.routes.hybrid_retrieve") as retrieve:
        with TestClient(app) as client, client.stream(
            "POST",
            "/ask/stream",
            headers={"X-Reso-Mode": "chat", "X-Reso-Session": "d" * 32},
            json={"question": "hello"},
        ) as response:
            lines = list(response.iter_lines())
    assert response.status_code == 200
    retrieve.assert_not_called()
    assert provider.stream_generate.call_args.args[0] == "hello"
    assert any('"content": "direct"' in line for line in lines)
    assert any('"source_type": "model"' in line for line in lines)

def test_consent_uses_tool_names():
    spec = Mock(enabled=True, requires_consent=True)
    registry = Mock()
    registry.list_for_llm.return_value = [{"type":"function","function":{"name":"send_email","parameters":{}}}]
    registry.get.return_value = spec
    llm = Mock()
    tool_call = Mock(id="1", name="send_email", arguments={"to":"a@example.com"})
    llm.chat.return_value = Mock(tool_calls=[tool_call])
    with patch("src.agent.loop.create_llm", return_value=llm):
        result = asyncio.run(run_agent("send", "Reso", registry, consent=[]))
    assert result["pending_consent"] == ["send_email"]


def test_approval_is_exact_single_use_and_bound_to_workspace(monkeypatch):
    from src.agent.registry import ToolRegistry, ToolSpec
    from src.llm.provider import ChatResponse, ToolCallItem
    from src.utils.workspace import session_id

    registry = ToolRegistry()
    observed = []

    def harmless_check(value):
        observed.append(value)
        return "ok"

    registry.register(ToolSpec("safe_demo", "A local test function", {}, harmless_check, requires_consent=True))
    next_argument = "original"

    def run(workspace, grants):
        token = session_id.set(workspace)
        try:
            llm = Mock()
            llm.chat.side_effect = [
                ChatResponse("", [ToolCallItem("id", "safe_demo", {"value": next_argument})]),
                ChatResponse("ok"),
            ]
            with patch("src.agent.loop.create_llm", return_value=llm):
                return asyncio.run(run_agent("check sample", "Reso", registry, consent=grants))
        finally:
            session_id.reset(token)

    initial = run("one", [])
    assert initial["pending_consent"] == ["safe_demo"]
    grant = initial["tool_calls"][0]["approval"]
    assert grant.startswith("reso_approval_")
    assert run("one", ["safe_demo"])["pending_consent"] == ["safe_demo"]
    assert run("two", [grant])["pending_consent"] == ["safe_demo"]
    next_argument = "changed"
    assert run("one", [grant])["pending_consent"] == ["safe_demo"]
    assert not observed
    next_argument = "original"
    assert run("one", [grant])["answer"] == "ok"
    assert observed == ["original"]
    assert run("one", [grant])["pending_consent"] == ["safe_demo"]
    assert observed == ["original"]


def test_approval_token_round_trips_over_api():
    grant = "reso_approval_" + "v" * 43

    async def pending(*_args, **_kwargs):
        return {"answer": "Approve", "tool_calls": [{"name": "safe_demo", "status": "pending", "approval": grant}],
                "pending_consent": ["safe_demo"]}

    with patch("src.api.routes.run_agent", pending):
        with TestClient(app) as client:
            response = client.post("/ask", headers={"X-Reso-Session": "j" * 32}, json={"question": "try"})
    assert response.status_code == 200
    assert response.json()["tool_calls"][0]["approval"] == grant
