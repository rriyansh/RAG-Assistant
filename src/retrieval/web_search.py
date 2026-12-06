"""Free live web search with a Wikipedia fallback."""
from concurrent.futures import Future, ThreadPoolExecutor, TimeoutError
from dataclasses import dataclass
import logging
from threading import BoundedSemaphore

import requests
from bs4 import BeautifulSoup

from src.utils.config import get_settings
from src.utils.logger import setup_logger

logger = setup_logger(__name__)
# Some search clients log their entire request URL, including the query.
logging.getLogger("primp").setLevel(logging.WARNING)
_workers = ThreadPoolExecutor(max_workers=6, thread_name_prefix="web-retrieval")
_capacity = BoundedSemaphore(6)


@dataclass
class WebResult:
    title: str
    url: str
    snippet: str


def _format_results(raw: list[dict], url_key: str) -> list[WebResult]:
    results: list[WebResult] = []
    for item in raw:
        url = str(item.get(url_key) or "")
        if not url or "grokipedia.com" in url:
            continue
        results.append(
            WebResult(
                title=item.get("title", ""),
                url=url,
                snippet=item.get("body", item.get("snippet", "")),
            )
        )
    return results


def _search_metasearch(query: str, max_results: int) -> list[WebResult]:
    try:
        from ddgs import DDGS
    except ImportError:
        logger.error("ddgs is not installed. Run uv pip install -r requirements.txt")
        return []

    try:
        raw = list(DDGS(timeout=4).text(query, max_results=max_results, backend="brave,duckduckgo"))
    except Exception as exc:
        logger.warning("Free web metasearch failed (%s).", type(exc).__name__)
        return []
    return _format_results(raw, "href")


def _search_wikipedia(query: str, max_results: int) -> list[WebResult]:
    try:
        response = requests.get(
            "https://en.wikipedia.org/w/rest.php/v1/search/page",
            params={"q": query, "limit": max_results},
            headers={"User-Agent": "RAG-Assistant/1.0 (https://github.com/rriyansh/RAG-Assistant)"},
            timeout=(4, 6),
        )
        response.raise_for_status()
        items = response.json().get("pages", [])
        return [
            WebResult(
                title=item.get("title", ""),
                url=f"https://en.wikipedia.org/?curid={item['id']}",
                snippet=BeautifulSoup(item.get("excerpt") or "", "html.parser").get_text(" ", strip=True),
            )
            for item in items if isinstance(item, dict) and isinstance(item.get("id"), int)
        ]
    except (requests.RequestException, ValueError, TypeError, AttributeError) as exc:
        logger.warning("Free Wikipedia search fallback failed (%s).", type(exc).__name__)
        return []


def _search_brave(query: str, max_results: int, token: str) -> list[WebResult]:
    try:
        response = requests.get(
            "https://api.search.brave.com/res/v1/web/search",
            params={"q": query, "count": min(max_results, 20), "safesearch": "moderate"},
            headers={"Accept": "application/json", "X-Subscription-Token": token},
            timeout=(3, 5),
            allow_redirects=False,
        )
        if response.status_code != 200:
            return []
        items = response.json().get("web", {}).get("results", [])
        return [
            WebResult(
                title=BeautifulSoup(item.get("title", ""), "html.parser").get_text(" ", strip=True),
                url=item.get("url", ""),
                snippet=BeautifulSoup(item.get("description", ""), "html.parser").get_text(" ", strip=True),
            )
            for item in items if isinstance(item, dict)
        ][:max_results]
    except (requests.RequestException, ValueError, TypeError, AttributeError) as exc:
        logger.warning("Brave Search is unavailable (%s).", type(exc).__name__)
        return []


def _start(fn, *args) -> Future[list[WebResult]] | None:
    if not _capacity.acquire(blocking=False):
        return None
    try:
        work = _workers.submit(fn, *args)
    except RuntimeError:
        _capacity.release()
        return None
    work.add_done_callback(lambda _: _capacity.release())
    return work


def _result(work: Future[list[WebResult]] | None, timeout: float) -> list[WebResult]:
    try:
        return [] if work is None else work.result(timeout=timeout)
    except (TimeoutError, RuntimeError):
        return []


def web_search(query: str, max_results: int | None = None) -> list[WebResult]:
    settings = get_settings()
    if not settings.web_search_enabled:
        return []

    limit = max(1, min(max_results or settings.web_search_max_results, 20))
    token = settings.reso_brave_search_api_key.get_secret_value().strip()
    if token:
        # The paid path does not send the query to a second service unless it fails.
        return _result(_start(_search_brave, query, limit, token), 6.0) or _result(
            _start(_search_wikipedia, query, limit), 4.0
        )
    primary = _start(_search_metasearch, query, limit)
    fallback = _start(_search_wikipedia, query, limit)
    return _result(primary, 5.0) or _result(fallback, 3.0)
