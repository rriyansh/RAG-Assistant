from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from dotenv import dotenv_values

from src.llm.provider import LLMProvider, custom_endpoint
from src.utils.config import get_settings
from src.utils.workspace import workspace_path

KEYS_PATH = Path("data/keys.json")
CONFIG_PATH = Path("data/config.json")
RUNTIME_ENTRY = "__runtime_v1"

PROVIDER_BASE_URLS: dict[str, str] = {
    "nvidia": "https://integrate.api.nvidia.com/v1",
    "grok": "https://api.x.ai/v1",
    "deepseek": "https://api.deepseek.com/v1",
    "qwen": "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
    "groq": "https://api.groq.com/openai/v1",
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai/",
    "openrouter": "https://openrouter.ai/api/v1",
    "kilo": "https://ai-gateway.kilo.ai/api/v1",
    "openai": "https://api.openai.com/v1",
    "anthropic": "https://api.anthropic.com/v1/",
    "mistral": "https://api.mistral.ai/v1",
    "ollama": "http://localhost:11434/v1",
}

PROVIDER_DEFAULT_MODELS: dict[str, str] = {
    "nvidia": "meta/llama-3.1-70b-instruct",
    "grok": "grok-2-latest",
    "deepseek": "deepseek-chat",
    "qwen": "qwen-plus",
    "groq": "llama-3.3-70b-versatile",
    "gemini": "gemini-2.5-flash",
    "openrouter": "openrouter/free",
    "kilo": "z-ai/glm-5:free",
    "openai": "gpt-4o-mini",
    "anthropic": "claude-sonnet-4-6",
    "mistral": "mistral-large-latest",
    "ollama": "llama3.2",
}


def _read_json(path: Path) -> dict[str, Any]:
    path = workspace_path(path)
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _deployment_value(name: str) -> str:
    # Operators following the documented .env flow need not source it in a shell.
    # An explicitly set process variable (including an empty one) takes precedence.
    if name in os.environ:
        return os.environ[name].strip()
    current = dotenv_values(".env", interpolate=False).get(name)
    return current.strip() if isinstance(current, str) else ""


def get_builtin_nvidia_key() -> str:
    return (_deployment_value("NVIDIA_API_KEY")
            or _deployment_value("DEFAULT_NVIDIA_API_KEY")
            or _deployment_value("FREE_NVIDIA_API_KEY"))


class ProviderConfigurationError(RuntimeError):
    """No usable model credentials/configuration for the requested workspace mode."""


def get_key(provider: str) -> dict[str, Any]:
    value = _read_json(KEYS_PATH).get(provider, {})
    return value if isinstance(value, dict) else {"api_key": str(value)}


def list_keys() -> dict[str, dict[str, bool]]:
    return {
        name: {"configured": bool(get_key(name).get("api_key")) or name == "ollama"}
        for name in _read_json(KEYS_PATH)
        if name != RUNTIME_ENTRY
    }


def runtime_config() -> dict[str, Any]:
    legacy = _read_json(CONFIG_PATH)
    state = _read_json(KEYS_PATH).get(RUNTIME_ENTRY)
    return dict(state) if isinstance(state, dict) else legacy


def provider_id(raw: str) -> str:
    name = raw.strip().lower()
    aliases = {"xai": "grok", "kilo-gateway": "kilo", "kilo_gateway": "kilo"}
    name = aliases.get(name, name)
    if name not in PROVIDER_BASE_URLS and name != "custom":
        raise ValueError("Choose a supported model provider.")
    return name


def provider_endpoint(provider: str, explicit: str = "") -> str:
    if provider == "custom":
        if not explicit.strip():
            raise ValueError("Enter the custom provider’s HTTPS or local endpoint.")
        try:
            return custom_endpoint(explicit)
        except ValueError as exc:
            raise ValueError("Enter a valid HTTPS or local HTTP provider endpoint.") from exc
    if provider == "ollama":
        address = explicit.strip() or _deployment_value("OLLAMA_BASE_URL") or PROVIDER_BASE_URLS[provider]
        try:
            return custom_endpoint(address)
        except ValueError as exc:
            raise ValueError("Enter a valid Ollama endpoint.") from exc
    endpoint = PROVIDER_BASE_URLS[provider]
    if explicit.strip() and explicit.strip().rstrip("/") != endpoint.rstrip("/"):
        raise ValueError("Select Custom to use a different endpoint. No key was sent.")
    return endpoint


def _environment_key(provider: str) -> str:
    variables = {"grok": ("XAI_API_KEY", "GROK_API_KEY"), "gemini": ("GEMINI_API_KEY", "GOOGLE_API_KEY"),
                 "custom": ("CUSTOM_LLM_API_KEY", "CUSTOM_API_KEY")}
    if provider == "nvidia":
        return get_builtin_nvidia_key()
    return next((key for variable in variables.get(provider, (f"{provider.upper()}_API_KEY",))
                 if (key := _deployment_value(variable))), "")


def resolve_provider() -> tuple[str, str, str, str, dict[str, Any]]:
    # Mode-scoped runtime selection and credentials share a single atomic snapshot.
    # A legacy selection may still live in config.json until the next write.
    keys = _read_json(KEYS_PATH)
    state = keys.get(RUNTIME_ENTRY)
    cfg = state if isinstance(state, dict) else _read_json(CONFIG_PATH)
    explicit_provider = bool(cfg.get("provider"))
    provider = provider_id(str(cfg.get("provider") or _deployment_value("LLM_PROVIDER") or get_settings().llm_provider or "nvidia"))

    def entry_for(name: str) -> dict[str, Any]:
        entry = keys.get(name)
        return (entry if isinstance(entry, dict) else {"api_key": str(entry)}) if entry else get_key(name)

    initial_provider = provider
    entry = entry_for(provider)
    hosted = bool(cfg.get("hosted"))
    key = "" if hosted else str(entry.get("api_key") or "").strip()
    if hosted and (provider != "nvidia" or not get_builtin_nvidia_key()):
        raise ProviderConfigurationError("Hosted NVIDIA is not available on this backend. Connect a provider in Settings.")
    if not key and not explicit_provider and provider != "ollama":
        for candidate, state in list_keys().items():
            if state.get("configured") and candidate != provider:
                try:
                    provider = provider_id(candidate)
                except ValueError:
                    continue
                entry = entry_for(provider)
                key = str(entry.get("api_key") or "").strip()
                break
    if not key:
        key = _environment_key(provider)
    if not key and not explicit_provider and provider != "ollama" and get_builtin_nvidia_key():
        provider, key, entry = "nvidia", get_builtin_nvidia_key(), {}
    if not key and provider != "ollama":
        raise ProviderConfigurationError("No API key is configured for this mode. Open Settings → API Keys to connect a provider.")

    model_config = cfg if provider == initial_provider else {}
    chosen_url = str(model_config.get("base_url") or entry.get("base_url") or "").strip()
    if provider == "custom":
        chosen_url = chosen_url or _deployment_value("CUSTOM_LLM_BASE_URL")
    # Never trust legacy base URLs on named providers. The selected provider
    # determines the destination that can receive its credential.
    if provider not in {"custom", "ollama"}:
        chosen_url = ""
    base_url = provider_endpoint(provider, chosen_url)
    setting_model = {
        "custom": "CUSTOM_LLM_MODEL", "ollama": "OLLAMA_MODEL", "grok": "XAI_MODEL",
    }.get(provider, f"{provider.upper()}_MODEL")
    model = str(model_config.get("model") or (None if hosted else entry.get("model")) or _deployment_value(setting_model)
                or PROVIDER_DEFAULT_MODELS.get(provider, "")).strip()
    if not model:
        raise ProviderConfigurationError("Choose a model for this provider in Settings → API Keys.")
    return provider, key, base_url, model, cfg


def create_llm() -> LLMProvider:
    _, key, base_url, model, cfg = resolve_provider()
    return LLMProvider(
        api_key=key or "ollama",
        base_url=base_url,
        model=model,
        temperature=float(cfg.get("temperature", 0.3)),
        max_tokens=int(cfg.get("max_tokens", getattr(get_settings(), "max_tokens", 1024))),
        top_p=float(cfg.get("top_p", 0.9)),
    )
