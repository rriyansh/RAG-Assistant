import builtins
from unittest.mock import patch

from fastapi.testclient import TestClient

from src.api.main import app
from src.retrieval.reranker import Reranker


def test_device_sessions_isolate_saved_keys(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    with TestClient(app) as client:
        first = {"X-Reso-Session": "a" * 32}
        second = {"X-Reso-Session": "b" * 32}
        saved = client.post("/keys/set", headers=first, json={"provider": "custom", "api_key": "first-secret"})
        assert saved.status_code == 200
        assert client.get("/keys", headers=first).json()["keys"]["custom"]["configured"] is True
        assert "custom" not in client.get("/keys", headers=second).json()["keys"]


def test_default_reranker_does_not_import_ml_stack(monkeypatch):
    monkeypatch.delenv("CROSS_ENCODER_ENABLED", raising=False)
    original_import = builtins.__import__

    def guarded_import(name, *args, **kwargs):
        if name.startswith("sentence_transformers") or name == "torch":
            raise AssertionError("optional ML stack was imported")
        return original_import(name, *args, **kwargs)

    with patch("builtins.__import__", side_effect=guarded_import):
        reranker = Reranker()
    assert reranker._use_cross_encoder is False


def test_key_verification_recovers_from_retired_model_and_activates(monkeypatch, tmp_path):
    class RetiredModelError(RuntimeError):
        status_code = 410

    attempts: list[str] = []

    def fake_init(self, api_key, base_url, model, **_kwargs):
        self.api_key = api_key
        self.base_url = base_url
        self.model = model

    def fake_generate(self, _prompt):
        attempts.append(self.model)
        if self.model == "retired-model":
            raise RetiredModelError()
        return "OK"

    def fake_list(_self):
        return ["current-chat-model"]

    monkeypatch.setattr("src.llm.provider.LLMProvider.__init__", fake_init)
    monkeypatch.setattr("src.llm.provider.LLMProvider.generate", fake_generate)
    monkeypatch.setattr("src.llm.provider.LLMProvider.list_models", fake_list)
    monkeypatch.chdir(tmp_path)
    with TestClient(app) as client:
        headers = {"X-Reso-Session": "c" * 32, "X-Reso-Mode": "chat"}
        response = client.post(
            "/keys/test",
            headers=headers,
            json={"provider": "custom", "api_key": "secret", "base_url": "https://provider.example/v1", "model": "retired-model", "activate": True},
        )
        config = client.get("/config", headers=headers)
        keys = client.get("/keys", headers=headers)
    assert response.status_code == 200
    assert response.json() == {"valid": True, "provider": "custom", "model": "current-chat-model"}
    assert config.json()["provider"] == "custom"
    assert config.json()["model"] == "current-chat-model"
    assert keys.json()["active_provider"] == "custom"
    assert keys.json()["keys"]["custom"]["configured"] is True
    assert attempts == ["retired-model", "current-chat-model"]
