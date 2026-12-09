"""Mem0 adapter supporting both managed API and self-hosted deployments.

The two modes do NOT share identical endpoints/auth: the adapter normalizes them.
  - mem0_api:          Authorization: Token <MEM0_API_KEY>, base https://api.mem0.ai
  - mem0_self_hosted:  Authorization: Token <MEM0_API_KEY> (optional), base MEM0_BASE_URL
All HTTP calls go through httpx so tests can mock the transport.
"""

from __future__ import annotations

import logging
from typing import Any

import httpx

from app.core.config import get_settings
from app.core.exceptions import BackendUnavailableError
from app.memory.providers.base import MemoryEntry, MemoryProvider, contains_forbidden_content

log = logging.getLogger(__name__)


class Mem0Adapter(MemoryProvider):
    def __init__(self, mode: str, client: httpx.AsyncClient | None = None) -> None:
        if mode not in {"mem0_api", "mem0_self_hosted"}:
            raise ValueError(f"Unsupported mem0 mode: {mode}")
        self.mode = mode
        self.name = mode
        self._client = client

    def _settings(self):
        return get_settings()

    async def _http(self) -> httpx.AsyncClient:
        s = self._settings()
        if not s.MEM0_API_KEY:
            raise BackendUnavailableError(f"{self.mode} requires MEM0_API_KEY")
        if self._client is not None:
            return self._client
        headers = {"Authorization": f"Token {s.MEM0_API_KEY}"}
        self._client = httpx.AsyncClient(
            base_url=s.MEM0_BASE_URL.rstrip("/"), headers=headers, timeout=15.0
        )
        return self._client

    def _namespace(self, user_id: str, project_id: str | None) -> dict[str, str]:
        """Request-level identity. The managed API rejects a bare top-level
        project_id (it demands org_id+project_id together), so project scoping
        travels inside metadata and is enforced client-side on reads."""
        return {"user_id": user_id}

    @staticmethod
    def _meta(
        project_id: str | None, category: str, metadata: dict[str, Any] | None
    ) -> dict[str, Any]:
        meta: dict[str, Any] = {"category": category, **(metadata or {})}
        if project_id:
            meta["project_id"] = project_id
        return meta

    @staticmethod
    def _in_project(item: dict[str, Any], project_id: str | None) -> bool:
        if not project_id:
            return True
        meta = item.get("metadata") or {}
        return meta.get("project_id") in (None, project_id)

    async def add(
        self,
        *,
        user_id: str,
        text: str,
        project_id: str | None = None,
        category: str = "general",
        metadata: dict[str, Any] | None = None,
    ) -> str:
        if contains_forbidden_content(text):
            log.warning("memory add refused: forbidden content", extra={"user_id": user_id})
            return ""
        client = await self._http()
        payload: dict[str, Any] = {
            "messages": [{"role": "user", "content": text}],
            **self._namespace(user_id, project_id),
            "metadata": self._meta(project_id, category, metadata),
        }
        resp = await client.post("/v1/memories/", json=payload)
        if resp.status_code not in (200, 201):
            log.warning("mem0 add failed", extra={"status": resp.status_code})
            return ""
        data = resp.json()
        # Managed API queues processing and answers a bare list with event_id;
        # self-hosted returns {"results": [...]} or a single memory object.
        if isinstance(data, list):
            first = data[0] if data else {}
            return str(first.get("id") or first.get("event_id") or "")
        results = data.get("results") or ([data] if data.get("id") else [])
        return str(results[0].get("id", "")) if results else ""

    async def search(
        self, *, user_id: str, query: str, project_id: str | None = None, limit: int = 5
    ) -> list[MemoryEntry]:
        client = await self._http()
        payload: dict[str, Any] = {
            "query": query,
            "limit": limit,
            **self._namespace(user_id, project_id),
        }
        resp = await client.post("/v1/memories/search/", json=payload)
        if resp.status_code != 200:
            return []
        body = resp.json()
        # Managed API answers a bare list; self-hosted answers {"results": [...]}.
        items = body if isinstance(body, list) else body.get("results", [])
        return [
            MemoryEntry(
                id=str(item.get("id", "")),
                text=str(item.get("memory", item.get("text", ""))),
                score=float(item.get("score", 0.0)),
                metadata=item.get("metadata") or {},
            )
            for item in items
            if self._in_project(item, project_id)
        ][:limit]

    async def get_all(
        self, *, user_id: str, project_id: str | None = None, limit: int = 50
    ) -> list[MemoryEntry]:
        client = await self._http()
        params: dict[str, str | int] = {**self._namespace(user_id, project_id), "limit": limit}
        resp = await client.get("/v1/memories/", params=params)
        if resp.status_code != 200:
            return []
        body = resp.json()
        items = body if isinstance(body, list) else body.get("results", [])
        return [
            MemoryEntry(
                id=str(i.get("id", "")),
                text=str(i.get("memory", "")),
                metadata=i.get("metadata") or {},
            )
            for i in items
            if self._in_project(i, project_id)
        ][:limit]

    async def delete(self, *, user_id: str, memory_id: str) -> bool:
        client = await self._http()
        resp = await client.delete(f"/v1/memories/{memory_id}/", params={"user_id": user_id})
        return resp.status_code in (200, 204)

    async def health(self) -> dict[str, Any]:
        """The managed API exposes no /health route; probe an authenticated
        memories listing instead (200 = key valid, 401 = bad key)."""
        try:
            client = await self._http()
            resp = await client.get("/v1/memories/", params={"user_id": "__health__", "limit": 1})
            return {
                "healthy": resp.status_code == 200,
                "provider": self.name,
                "mode": self.mode,
                "http": resp.status_code,
            }
        except BackendUnavailableError as exc:
            return {"healthy": False, "provider": self.name, "reason": str(exc)}
