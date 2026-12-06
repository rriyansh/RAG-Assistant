# src/api/schemas.py
from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field


class ToolCallSchema(BaseModel):
    id: str = ""
    approval: str | None = None
    name: str
    args: dict[str, Any] = Field(default_factory=dict)
    result_summary: str = ""
    status: Literal["pending", "ok", "error"] = "ok"
    duration_ms: int = 0
    error: str | None = None


class AskRequest(BaseModel):
    question: str = Field(..., min_length=1)
    assistant_name: str = Field(default="Assistant")
    consent: list[str] = Field(default_factory=list, max_length=32)


class AskResponse(BaseModel):
    answer: str
    sources: list[dict[str, Any]] = Field(default_factory=list)
    source_type: str = "hybrid"
    tool_calls: list[ToolCallSchema] = Field(default_factory=list)
    pending_consent: list[str] = Field(default_factory=list)


class PluginInfoSchema(BaseModel):
    name: str
    description: str
    requires_consent: bool
    source: Literal["internal", "connector", "mcp"]
    enabled: bool = True
    server_id: str | None = None


class PluginsListResponse(BaseModel):
    plugins: list[PluginInfoSchema]


class PluginEnableRequest(BaseModel):
    name: str
    enabled: bool


class MCPServerCreateRequest(BaseModel):
    id: str = Field(..., min_length=1, pattern=r"^[a-zA-Z0-9_-]+$")
    transport: Literal["http", "stdio"] = "http"
    url: str = ""
    command: str = ""
    args: list[str] = Field(default_factory=list)
    prefix: str = Field(default="mcp_", min_length=1, pattern=r"^[a-zA-Z0-9_]+$")


class PluginEnableResponse(BaseModel):
    name: str
    enabled: bool
    status: str = "ok"


class ConnectorFieldSchema(BaseModel):
    key: str
    label: str
    type: str
    placeholder: str
    required: bool = True
    helper_text: str = ""


class ConnectorInfoSchema(BaseModel):
    id: str
    name: str
    category: str
    description: str
    auth_type: str
    built_in: bool = False
    connected: bool = False
    enabled: bool = False
    status: str = "disconnected"
    account_label: str = ""
    tool_count: int = 0
    tools: list[str] = Field(default_factory=list)
    fields: list[ConnectorFieldSchema] = Field(default_factory=list)


class ConnectorsListResponse(BaseModel):
    connectors: list[ConnectorInfoSchema]


class ConnectorConnectRequest(BaseModel):
    id: str = Field(..., min_length=1)
    credentials: dict[str, Any] = Field(default_factory=dict)


class CustomConnectorCreateRequest(BaseModel):
    id: str = Field(..., min_length=1, pattern=r"^[a-zA-Z0-9_-]+$")
    name: str = Field(..., min_length=1)
    description: str = Field(default="Custom REST Webhook Connector")
    endpoint_url: str = Field(..., min_length=1)
    method: Literal["GET", "POST"] = "POST"
    api_key: str = ""


class ConnectorToggleRequest(BaseModel):
    id: str
    enabled: bool


class KeyDetectRequest(BaseModel):
    api_key: str = Field(max_length=8192)


class KeyTestRequest(BaseModel):
    provider: str = Field(min_length=1, max_length=60)
    api_key: str = Field(default="", max_length=8192)
    activate: bool = False
    base_url: str | None = Field(default=None, max_length=2048)
    model: str | None = Field(default=None, max_length=300)


class KeySetRequest(BaseModel):
    provider: str = Field(min_length=1, max_length=60)
    api_key: str = Field(default="", max_length=8192)
    base_url: str | None = Field(default=None, max_length=2048)
    model: str | None = Field(default=None, max_length=300)


class ThinkingGenerateRequest(BaseModel):
    question: str
    assistant_name: str = "Assistant"


class PromptEnhanceRequest(BaseModel):
    prompt: str


class ConfigUpdateRequest(BaseModel):
    provider: str | None = None
    hosted: bool | None = None
    model: str | None = None
    base_url: str | None = None
    temperature: float | None = Field(default=None, ge=0, le=2)
    max_tokens: int | None = Field(default=None, ge=1, le=32768)
    top_p: float | None = Field(default=None, ge=0, le=1)


class ConfigParamsUpdateRequest(BaseModel):
    temperature: float | None = Field(default=None, ge=0, le=2)
    max_tokens: int | None = Field(default=None, ge=1, le=32768)
    top_p: float | None = Field(default=None, ge=0, le=1)

class GitHubCommitRequest(BaseModel):
    args: dict[str, Any]
