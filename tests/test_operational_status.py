from fastapi.testclient import TestClient

from src.api import company_store
from src.api.main import app


def test_local_status_is_passive_and_does_not_create_session(monkeypatch):
    monkeypatch.setenv("RESO_DEPLOYMENT_MODE", "local")

    def unexpected_call(*args, **kwargs):
        raise AssertionError("Passive health must not make provider or embedding calls")

    monkeypatch.setattr("src.api.routes.create_llm", unexpected_call)
    monkeypatch.setattr("src.embeddings.embedder.embed_query", unexpected_call)
    with TestClient(app) as client:
        response = client.get("/health/status")
        head = client.head("/health/status")
    assert response.status_code == 200
    assert response.json() == {"status": "ready", "mode": "local", "checks": {"configuration": "ok"}}
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert "set-cookie" not in response.headers
    assert head.status_code == 200 and not head.content


def _company_environment(monkeypatch, tmp_path):
    directory = tmp_path / "private-probe-volume"
    monkeypatch.setenv("RESO_DEPLOYMENT_MODE", "company")
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS", "https://private-dashboard.example")
    monkeypatch.setenv("RESO_SUPABASE_URL", "https://private-auth.example")
    monkeypatch.setenv("RESO_SUPABASE_ANON_KEY", "do-not-return-this-auth-key")
    monkeypatch.setenv("RESO_COMPANY_DATA_DIR", str(directory))
    monkeypatch.setenv("RESO_COMPANY_LLM_BASE_URL", "https://private-model.example/v1")
    monkeypatch.setenv("RESO_COMPANY_LLM_MODEL", "private-model")
    monkeypatch.setenv("RESO_COMPANY_LLM_API_KEY", "do-not-return-this-model-key")
    return directory


def test_company_readiness_detects_missing_and_locked_storage(monkeypatch, tmp_path):
    directory = _company_environment(monkeypatch, tmp_path)
    client = TestClient(app)  # Before lifespan so the health probe is the only attempted operation.
    missing = client.get("/health/status")
    assert missing.status_code == 503
    assert missing.json()["checks"]["storage"] == "unavailable"
    assert not directory.exists()

    with company_store.database(write=True):
        assert client.get("/health/ready").status_code == 503  # write reservation is already held

    ready = client.get("/health/status")
    assert ready.status_code == 200
    assert ready.json() == {
        "status": "ready",
        "mode": "company",
        "checks": {"configuration": "ok", "storage": "ok", "model": "ok"},
    }
    for sensitive in ("private", "do-not-return", str(tmp_path)):
        assert sensitive not in ready.text
    assert client.get("/health/ready").json() == ready.json()
    assert client.get("/health").json() == {"mode": "company", "status": "ok"}


def test_company_model_config_is_not_inferred_or_exposed(monkeypatch, tmp_path):
    _company_environment(monkeypatch, tmp_path)
    monkeypatch.delenv("RESO_COMPANY_LLM_API_KEY")
    with TestClient(app) as client:
        status = client.get("/health/status")
    assert status.status_code == 503
    assert status.json()["checks"] == {
        "configuration": "ok", "storage": "ok", "model": "not_configured",
    }
    assert status.headers["cache-control"] == "no-store"
    assert "set-cookie" not in status.headers
