

# src/llm/provider.py
from __future__ import annotations

import json
import logging
import random
import time
from urllib.parse import urlparse
from dataclasses import dataclass, field
from typing import Any

import httpx
from openai import OpenAI

logger = logging.getLogger(__name__)

class ProviderResponseError(RuntimeError):
    pass

def custom_endpoint(value: str) -> str:
    parsed = urlparse(value.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("Invalid custom endpoint")
    if parsed.scheme == "http" and parsed.hostname not in {"localhost", "127.0.0.1", "::1"}:
        raise ValueError("Remote custom endpoints must use HTTPS")
    path = parsed.path.rstrip("/")
    if path.endswith("/chat/completions"):
        path = path[:-len("/chat/completions")]
    return parsed._replace(path=path.rstrip("/"), params="", query="", fragment="").geturl()


@dataclass
class ToolCallItem:
    id: str
    name: str
    arguments: dict[str, Any]
    raw_arguments: str = "{}"


@dataclass
class ChatResponse:
    content: str
    tool_calls: list[ToolCallItem] = field(default_factory=list)

    def as_message(self) -> dict[str, Any]:
        msg: dict[str, Any] = {
            "role": "assistant",
            "content": self.content if self.content else None,
        }
        if self.tool_calls:
            msg["tool_calls"] = [
                {
                    "id": tc.id,
                    "type": "function",
                    "function": {
                        "name": tc.name,
                        "arguments": tc.raw_arguments,
                    },
                }
                for tc in self.tool_calls
            ]
        return msg

    def __getitem__(self, key: str) -> Any:
        if key == "content":
            return self.content
        if key == "tool_calls":
            return [
                {"id": tc.id, "name": tc.name, "arguments": tc.arguments}
                for tc in self.tool_calls
            ]
        raise KeyError(key)

    def get(self, key: str, default: Any = None) -> Any:
        try:
            return self[key]
        except KeyError:
            return default


class LLMProvider:
    """OpenAI-compatible LLM wrapper supporting both standard generation and tool-calling."""

    def __init__(
        self,
        api_key: str,
        base_url: str,
        model: str,
        temperature: float = 0.3,
        max_tokens: int = 1024,
        top_p: float = 0.9,
        timeout: float = 22.0,
        retry_attempts: int = 2,
    ) -> None:
        self.api_key = api_key
        self.base_url = base_url
        self.model = model
        self.temperature = temperature
        self.max_tokens = max_tokens
        self.top_p = top_p
        self.retry_attempts = retry_attempts
        self.client = OpenAI(
            api_key=api_key or "ollama",
            base_url=base_url,
            timeout=timeout,
            max_retries=0,
            http_client=httpx.Client(timeout=timeout, follow_redirects=False, trust_env=False),
        )

    def list_models(self) -> list[str]:
        return [item.id for item in self.client.models.list().data if getattr(item, "id", None)]

    def _completion(self, **kwargs: Any):
        model = str(kwargs.get("model") or "").lower()
        base = getattr(self, "base_url", "")
        if urlparse(base).hostname == "api.openai.com" and model.startswith(("gpt-5", "o1", "o3", "o4")):
            if "max_tokens" in kwargs:
                kwargs["max_completion_tokens"] = kwargs.pop("max_tokens")
            kwargs.pop("temperature", None)
            kwargs.pop("top_p", None)
            # First-generation o1 models do not accept the system role.
            if model.startswith("o1-") and kwargs.get("messages"):
                kwargs["messages"] = [
                    {**entry, "role": "developer"} if entry.get("role") == "system" else entry
                    for entry in kwargs["messages"]
                ]
        retries = getattr(self, "retry_attempts", 2)
        for attempt in range(retries + 1):
            try:
                return self.client.chat.completions.create(**kwargs)
            except Exception as exc:
                status = getattr(exc, "status_code", None)
                if status != 429 and (not isinstance(status, int) or status < 500):
                    raise
                if attempt == retries:
                    raise
                time.sleep(min(8.0, (2 ** attempt) + random.uniform(0.0, 0.5)))

    def generate(
        self,
        prompt: str,
        system_prompt: str = "You are a helpful AI assistant.",
        temperature: float | None = None,
        max_tokens: int | None = None,
    ) -> str:
        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": prompt},
        ]
        response = self._completion(
            model=self.model,
            messages=messages,  # type: ignore[arg-type]
            temperature=temperature if temperature is not None else self.temperature,
            max_tokens=max_tokens if max_tokens is not None else self.max_tokens,
            top_p=self.top_p,
        )
        if not getattr(response, "choices", None):
            raise ProviderResponseError("Provider returned no choices")
        content = response.choices[0].message.content
        return content.strip() if content else ""

    def stream_generate(
        self,
        prompt: str,
        system_prompt: str = "You are a helpful AI assistant.",
    ):
        stream = self._completion(
            model=self.model,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": prompt},
            ],
            temperature=self.temperature,
            max_tokens=self.max_tokens,
            top_p=self.top_p,
            stream=True,
        )
        for chunk in stream:
            content = chunk.choices[0].delta.content if chunk.choices else None
            if content:
                yield content

    def chat(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        temperature: float | None = None,
        max_tokens: int | None = None,
    ) -> ChatResponse:
        kwargs: dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "temperature": temperature if temperature is not None else self.temperature,
            "max_tokens": max_tokens if max_tokens is not None else self.max_tokens,
            "top_p": self.top_p,
        }
        if tools:
            kwargs["tools"] = tools
            kwargs["tool_choice"] = "auto"

        response = self._completion(**kwargs)
        msg = response.choices[0].message
        content = (msg.content or "").strip()

        parsed_calls: list[ToolCallItem] = []
        raw_tool_calls = getattr(msg, "tool_calls", None)
        if raw_tool_calls:
            for tc in raw_tool_calls:
                raw_args = tc.function.arguments or "{}"
                try:
                    loaded = json.loads(raw_args)
                    args_dict = loaded if isinstance(loaded, dict) else {"value": loaded}
                except json.JSONDecodeError:
                    args_dict = {}
                parsed_calls.append(
                    ToolCallItem(
                        id=tc.id or f"call_{tc.function.name}",
                        name=tc.function.name,
                        arguments=args_dict,
                        raw_arguments=raw_args if isinstance(raw_args, str) else json.dumps(args_dict),
                    )
                )

        return ChatResponse(content=content, tool_calls=parsed_calls)
