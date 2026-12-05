"""MemoryProvider abstraction: isolates managed Mem0 API vs self-hosted deployments."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any

# Never persist these categories of content in memory.
FORBIDDEN_MEMORY_KEYWORDS = (
    "api_key",
    "apikey",
    "password",
    "secret",
    "token",
    "private_key",
    "keystore",
    "certificate",
    "credential",
)


@dataclass
class MemoryEntry:
    id: str
    text: str
    score: float = 0.0
    metadata: dict[str, Any] = field(default_factory=dict)


class MemoryProvider(ABC):
    """Common interface for user/project/error memory. Namespaced by user+project."""

    name: str = "abstract"

    @abstractmethod
    async def add(
        self,
        *,
        user_id: str,
        text: str,
        project_id: str | None = None,
        category: str = "general",
        metadata: dict[str, Any] | None = None,
    ) -> str:
        """Store a memory; returns its id. Refuses secrets."""

    @abstractmethod
    async def search(
        self, *, user_id: str, query: str, project_id: str | None = None, limit: int = 5
    ) -> list[MemoryEntry]:
        pass

    @abstractmethod
    async def get_all(
        self, *, user_id: str, project_id: str | None = None, limit: int = 50
    ) -> list[MemoryEntry]:
        pass

    @abstractmethod
    async def delete(self, *, user_id: str, memory_id: str) -> bool:
        pass

    @abstractmethod
    async def health(self) -> dict[str, Any]:
        pass


def contains_forbidden_content(text: str) -> bool:
    lowered = text.lower()
    return any(word in lowered for word in FORBIDDEN_MEMORY_KEYWORDS)
