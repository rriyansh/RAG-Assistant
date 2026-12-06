from fastapi.testclient import TestClient

from src.api import workshop_research as research
from src.api.main import app
from src.retrieval.web_search import WebResult


def test_workshop_sends_only_explicit_query_and_filters_results(monkeypatch):
    sent = []

    def search(query, max_results):
        sent.append((query, max_results))
        return [
            WebResult("Public design guide", "https://design.example.org/guide#intro", "Description"),
            WebResult("Duplicate", "https://design.example.org/guide", ""),
            WebResult("Non-public", "https://127.0.0.1/health", "Not a public source"),
            WebResult("Untrusted protocol", "file:///tmp/confidential.txt", ""),
            WebResult("Credentials in URL", "https://name:secret@design.example.org/guide", ""),
        ]

    monkeypatch.setattr(research, "web_search", search)
    client = TestClient(app)
    response = client.post("/workshop/research", json={"query": "  editorial   portfolio  ideas "})
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {"results": [
        {"title": "Public design guide", "url": "https://design.example.org/guide", "snippet": "Description"}
    ]}
    assert sent == [("editorial portfolio ideas", 8)]


def test_workshop_rejects_drafts_and_oversize_before_a_provider_call(monkeypatch):
    def forbidden(*args, **kwargs):
        raise AssertionError("Invalid input must never reach search")

    monkeypatch.setattr(research, "web_search", forbidden)
    client = TestClient(app)
    assert client.post("/workshop/research", json={"query": "design", "draft": "private"}).status_code == 422
    assert client.post("/workshop/research", json={"query": "x" * 2050}).status_code == 413
    assert client.post("/workshop/research", content="not a query").status_code == 415


def test_company_mode_does_not_expose_public_workshop_research(monkeypatch):
    monkeypatch.setenv("RESO_DEPLOYMENT_MODE", "company")
    assert TestClient(app).post("/workshop/research", json={"query": "design"}).status_code == 404


def test_configured_search_sends_no_secondary_query_on_success(monkeypatch):
    from types import SimpleNamespace
    from pydantic import SecretStr
    from src.retrieval import web_search

    monkeypatch.setattr(web_search, "get_settings", lambda: SimpleNamespace(
        web_search_enabled=True, web_search_max_results=4,
        reso_brave_search_api_key=SecretStr("fixture-search-token"),
    ))
    transmitted = []

    def brave(q, limit, key):
        transmitted.append((q, limit, key))
        return [WebResult("Public result", "https://design.example.org", "Summary")]

    def unexpected(*args):
        raise AssertionError("Successful primary search must not send a second query")

    monkeypatch.setattr(web_search, "_search_brave", brave)
    monkeypatch.setattr(web_search, "_search_wikipedia", unexpected)
    monkeypatch.setattr(web_search, "_search_metasearch", unexpected)
    assert web_search.web_search("design", 3)[0].title == "Public result"
    assert transmitted == [("design", 3, "fixture-search-token")]
