"""Disabled memory provider: explicit degraded mode when no Mem0 is configured."""

from __future__ import annotations

from typing import Any

from app.memory.providers.base import MemoryEntry, MemoryProvider


class DisabledMemoryProvider(MemoryProvider):
    name = "disabled"

    async def add(
        self,
        *,
        user_id: str,
        text: str,
        project_id: str | None = None,
        category: str = "general",
        metadata: dict[str, Any] | None = None,
    ) -> str:
        return ""

    async def search(
        self, *, user_id: str, query: str, project_id: str | None = None, limit: int = 5
    ) -> list[MemoryEntry]:
        return []

    async def get_all(
        self, *, user_id: str, project_id: str | None = None, limit: int = 50
    ) -> list[MemoryEntry]:
        return []

    async def delete(self, *, user_id: str, memory_id: str) -> bool:
        return False

    async def health(self) -> dict[str, Any]:
        return {"healthy": False, "provider": self.name, "reason": "MEMORY_PROVIDER=disabled"}
