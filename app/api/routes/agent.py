"""Agent API: scoped operations for external AI agents (dedicated AGENT_API_KEY)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.service import AgentService, agent_service_from_env
from app.api.dependencies.auth import require_agent_key
from app.models.base import get_session
from app.schemas.build import BuildRequestV1
from app.schemas.responses import BuildAccepted

router = APIRouter(prefix="/agent", tags=["agent"], dependencies=[Depends(require_agent_key)])


def _agent_service(request: Request) -> AgentService:
    return getattr(request.app.state, "agent_service", None) or agent_service_from_env()


class MemoryQuery(BaseModel):
    user_id: str = Field(min_length=1, max_length=128)
    query: str = Field(min_length=1, max_length=2000)
    project_id: str | None = Field(default=None, max_length=128)


class MemoryAdd(BaseModel):
    user_id: str = Field(min_length=1, max_length=128)
    text: str = Field(min_length=1, max_length=4000)
    project_id: str | None = Field(default=None, max_length=128)
    category: str = Field(default="general", pattern="^(preference|project|error|general)$")


@router.post("/builds", response_model=BuildAccepted, status_code=202)
async def agent_submit_build(
    payload: BuildRequestV1, request: Request, session: AsyncSession = Depends(get_session)
) -> BuildAccepted:
    build_id, replayed = await _agent_service(request).submit_build(
        session, payload.command, payload.idempotency_key
    )
    if not replayed:
        await request.app.state.queue.enqueue(
            build_id, payload.command.normalized(), payload.command.priority
        )
    return BuildAccepted(build_id=build_id, status="queued", idempotent_replay=replayed)


@router.get("/builds/{build_id}")
async def agent_get_build(
    build_id: str, request: Request, session: AsyncSession = Depends(get_session)
) -> dict[str, object]:
    record = await _agent_service(request).get_build(session, build_id)
    return {
        "build_id": record.build_id,
        "status": record.status,
        "name": record.name,
        "version": record.version,
        "extension": record.extension,
        "source": record.source,
        "error_code": record.error_code,
        "message": record.error_message,
        "download_url": record.download_url,
        "sha256": record.sha256,
    }


@router.post("/builds/{build_id}/cancel")
async def agent_cancel_build(
    build_id: str, request: Request, session: AsyncSession = Depends(get_session)
) -> dict[str, object]:
    record = await _agent_service(request).cancel_build(session, build_id)
    return {"build_id": record.build_id, "status": record.status}


@router.get("/builds/{build_id}/explain")
async def agent_explain_failure(
    build_id: str, request: Request, session: AsyncSession = Depends(get_session)
) -> dict[str, object]:
    return await _agent_service(request).explain_failure(session, build_id)


@router.post("/memory/search")
async def agent_memory_search(payload: MemoryQuery, request: Request) -> dict[str, object]:
    from app.memory.memory_service import MemoryService

    service = MemoryService()
    entries = await service.recall(payload.user_id, payload.query, payload.project_id)
    return {"results": [{"id": e.id, "text": e.text, "score": e.score} for e in entries]}


@router.post("/memory/add")
async def agent_memory_add(payload: MemoryAdd, request: Request) -> dict[str, object]:
    from app.memory.memory_service import MemoryService

    service = MemoryService()
    memory_id = await service._provider.add(
        user_id=payload.user_id,
        text=payload.text,
        project_id=payload.project_id,
        category=payload.category,
    )
    return {"memory_id": memory_id}
