"""MemoryService: single entry point used by the app; picks the provider from config."""

from __future__ import annotations

from typing import Any

from app.core.config import get_settings
from app.memory.providers.base import MemoryEntry, MemoryProvider
from app.memory.providers.disabled import DisabledMemoryProvider
from app.memory.providers.mem0_adapter import Mem0Adapter


def get_memory_provider() -> MemoryProvider:
    settings = get_settings()
    if settings.MEMORY_PROVIDER == "mem0_api":
        return Mem0Adapter("mem0_api")
    if settings.MEMORY_PROVIDER == "mem0_self_hosted":
        return Mem0Adapter("mem0_self_hosted")
    return DisabledMemoryProvider()


class MemoryService:
    """Namespace-isolated memory facade (user + project scoping, retention-friendly)."""

    def __init__(self, provider: MemoryProvider | None = None) -> None:
        self._provider = provider or get_memory_provider()

    @property
    def provider(self) -> MemoryProvider:
        return self._provider

    async def remember_preference(
        self, user_id: str, text: str, project_id: str | None = None
    ) -> str:
        return await self._provider.add(
            user_id=user_id, text=text, project_id=project_id, category="preference"
        )

    async def remember_project(self, user_id: str, text: str, project_id: str) -> str:
        return await self._provider.add(
            user_id=user_id, text=text, project_id=project_id, category="project"
        )

    async def remember_error(self, user_id: str, text: str, project_id: str | None = None) -> str:
        return await self._provider.add(
            user_id=user_id,
            text=text,
            project_id=project_id,
            category="error",
            metadata={"retryable_hint": True},
        )

    async def recall(
        self, user_id: str, query: str, project_id: str | None = None, limit: int = 5
    ) -> list[MemoryEntry]:
        return await self._provider.search(
            user_id=user_id, query=query, project_id=project_id, limit=limit
        )

    async def forget(self, user_id: str, memory_id: str) -> bool:
        return await self._provider.delete(user_id=user_id, memory_id=memory_id)

    async def health(self) -> dict[str, Any]:
        return await self._provider.health()
