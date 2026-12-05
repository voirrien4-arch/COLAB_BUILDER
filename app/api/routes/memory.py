"""Memory API (client-facing, API-key protected)."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.api.dependencies.auth import require_api_key
from app.memory.memory_service import MemoryService

router = APIRouter(prefix="/memory", tags=["memory"], dependencies=[Depends(require_api_key)])


class MemoryAddIn(BaseModel):
    user_id: str = Field(min_length=1, max_length=128)
    text: str = Field(min_length=1, max_length=4000)
    project_id: str | None = Field(default=None, max_length=128)
    category: str = Field(default="general", pattern="^(preference|project|error|general)$")


class MemorySearchIn(BaseModel):
    user_id: str = Field(min_length=1, max_length=128)
    query: str = Field(min_length=1, max_length=2000)
    project_id: str | None = Field(default=None, max_length=128)
    limit: int = Field(default=5, ge=1, le=50)


@router.post("/add")
async def memory_add(payload: MemoryAddIn) -> dict[str, str]:
    service = MemoryService()
    memory_id = await service._provider.add(
        user_id=payload.user_id,
        text=payload.text,
        project_id=payload.project_id,
        category=payload.category,
    )
    return {"memory_id": memory_id}


@router.post("/search")
async def memory_search(payload: MemorySearchIn) -> dict[str, list[dict[str, object]]]:
    service = MemoryService()
    entries = await service.recall(
        payload.user_id, payload.query, payload.project_id, payload.limit
    )
    return {"results": [{"id": e.id, "text": e.text, "score": e.score} for e in entries]}


@router.delete("/{memory_id}")
async def memory_delete(memory_id: str, user_id: str) -> dict[str, bool]:
    service = MemoryService()
    ok = await service.forget(user_id, memory_id)
    return {"deleted": ok}


@router.get("/health")
async def memory_health() -> dict[str, object]:
    return await MemoryService().health()
