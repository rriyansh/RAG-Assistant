from unittest.mock import AsyncMock

from fastapi.testclient import TestClient

from src.api.main import app
from src.llm.factory import PROVIDER_BASE_URLS, PROVIDER_DEFAULT_MODELS


def test_kilo_gateway_registry() -> None:
    assert PROVIDER_BASE_URLS["kilo"] == "https://ai-gateway.kilo.ai/api/v1"
    assert PROVIDER_DEFAULT_MODELS["kilo"].endswith(":free")


def test_mcp_http_server_api(monkeypatch) -> None:
    created = {
        "id": "docs",
        "transport": "http",
        "status": "connected",
        "tool_count": 3,
        "url_or_command": "https://mcp.example.com/mcp",
    }
    add = AsyncMock(return_value=created)
    remove = AsyncMock(return_value=True)
    monkeypatch.setattr("src.api.routes.mcp_manager.add_http_server", add)
    monkeypatch.setattr("src.api.routes.mcp_manager.remove_server", remove)
    monkeypatch.setattr("src.api.routes.mcp_manager.get_servers", lambda: [created])

    with TestClient(app) as client:
        headers = {"X-Reso-Session": "m" * 32, "X-Reso-Mode": "agent"}
        response = client.post(
            "/mcp/servers",
            headers=headers,
            json={
                "id": "docs",
                "transport": "http",
                "url": "https://mcp.example.com/mcp",
                "prefix": "mcp_docs_",
            },
        )
        listed = client.get("/mcp/servers", headers=headers)
        deleted = client.delete("/mcp/servers/docs", headers=headers)

    assert response.status_code == 200
    assert response.json()["tool_count"] == 3
    assert listed.json() == {"servers": [created]}
    assert deleted.json() == {"removed": True, "id": "docs"}
    add.assert_awaited_once_with("docs", "https://mcp.example.com/mcp", "mcp_docs_")
    remove.assert_awaited_once_with("docs")
