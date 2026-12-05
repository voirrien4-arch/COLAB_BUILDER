"""API response schemas."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict

BuildStatus = Literal[
    "queued",
    "preparing",
    "building",
    "packaging",
    "uploading",
    "completed",
    "failed",
    "cancelled",
]


class BuildAccepted(BaseModel):
    model_config = ConfigDict(extra="forbid")
    build_id: str
    status: BuildStatus
    idempotent_replay: bool = False


class BuildStatusResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    build_id: str
    status: BuildStatus
    name: str
    version: str
    extension: str
    source: str
    error_code: str | None = None
    message: str | None = None
    retryable: bool = False
    download_url: str | None = None
    sha256: str | None = None
    created_at: datetime
    updated_at: datetime
    progress: dict[str, Any] = {}


class ErrorResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    error: dict[str, Any]


class HealthResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: str
    version: str
    backend: str
    memory_provider: str
    storage_provider: str
