"""Pluggable build backend interface."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any

from app.schemas.build import BuildCommandV1


@dataclass
class BuildSubmission:
    run_id: str
    backend: str
    details: dict[str, Any] = field(default_factory=dict)


@dataclass
class BuildStatusInfo:
    status: str  # queued|running|success|failure|cancelled
    conclusion: str | None = None
    logs_url: str | None = None
    artifact_urls: list[str] = field(default_factory=list)
    details: dict[str, Any] = field(default_factory=dict)


class BuildBackend(ABC):
    """Common interface every build provider must implement."""

    name: str = "abstract"

    @abstractmethod
    async def submit_build(self, command: BuildCommandV1, build_id: str) -> BuildSubmission:
        """Start a remote build; returns a provider run identifier."""

    @abstractmethod
    async def get_build_status(
        self, run_id: str, requested_extension: str | None = None
    ) -> BuildStatusInfo:
        """Poll provider status, optionally selecting the requested artifact type."""

    @abstractmethod
    async def cancel_build(self, run_id: str) -> bool:
        """Request cancellation; returns True if accepted."""

    @abstractmethod
    async def download_artifact(self, artifact_url: str) -> bytes:
        """Fetch artifact bytes (provider URLs are temporary)."""

    @abstractmethod
    async def get_backend_health(self) -> dict[str, Any]:
        """Health probe for this backend."""

    async def get_logs(self, run_id: str) -> str:
        return ""
