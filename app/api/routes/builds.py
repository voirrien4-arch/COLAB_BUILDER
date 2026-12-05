"""Build API routes (v1)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies.auth import require_api_key
from app.core.exceptions import NotFoundError
from app.models.base import get_session
from app.schemas.build import BuildRequestV1
from app.schemas.responses import BuildAccepted, BuildStatusResponse
from app.services import build_service

router = APIRouter(prefix="/builds", tags=["builds"])


def _queue(request: Request):
    return request.app.state.queue


@router.post(
    "", response_model=BuildAccepted, status_code=202, dependencies=[Depends(require_api_key)]
)
async def submit_build(
    payload: BuildRequestV1,
    request: Request,
    session: AsyncSession = Depends(get_session),
) -> BuildAccepted:
    record, replayed = await build_service.create_build(
        session, payload.command, payload.idempotency_key
    )
    if not replayed:
        await _queue(request).enqueue(record.build_id, record.command_json, record.priority)
    return BuildAccepted(
        build_id=record.build_id,
        status=record.status,
        idempotent_replay=replayed,
    )


@router.get(
    "/{build_id}", response_model=BuildStatusResponse, dependencies=[Depends(require_api_key)]
)
async def get_build_status(
    build_id: str, session: AsyncSession = Depends(get_session)
) -> BuildStatusResponse:
    record = await build_service.get_build(session, build_id)
    return BuildStatusResponse(
        build_id=record.build_id,
        status=record.status,
        name=record.name,
        version=record.version,
        extension=record.extension,
        source=record.source,
        error_code=record.error_code,
        message=record.error_message,
        retryable=record.retryable,
        download_url=record.download_url,
        sha256=record.sha256,
        created_at=record.created_at,
        updated_at=record.updated_at,
        progress=record.progress or {},
    )


@router.post(
    "/{build_id}/cancel",
    response_model=BuildStatusResponse,
    dependencies=[Depends(require_api_key)],
)
async def cancel_build(
    build_id: str, session: AsyncSession = Depends(get_session)
) -> BuildStatusResponse:
    record = await build_service.get_build(session, build_id)
    record = await build_service.cancel_build(session, record)
    return BuildStatusResponse(
        build_id=record.build_id,
        status=record.status,
        name=record.name,
        version=record.version,
        extension=record.extension,
        source=record.source,
        error_code=record.error_code,
        message=record.error_message,
        retryable=record.retryable,
        download_url=record.download_url,
        sha256=record.sha256,
        created_at=record.created_at,
        updated_at=record.updated_at,
        progress=record.progress or {},
    )


@router.get("/{build_id}/logs", dependencies=[Depends(require_api_key)])
async def get_build_logs(
    build_id: str, session: AsyncSession = Depends(get_session)
) -> dict[str, str]:
    record = await build_service.get_build(session, build_id)
    logs = ""
    backend = getattr(record, "backend", None)
    run_id = record.backend_run_id
    if backend == "github_actions" and run_id:
        from app.backends.github_actions.adapter import GitHubActionsBackend

        logs = await GitHubActionsBackend().get_logs(run_id)
    return {"build_id": build_id, "logs": logs or "(no logs yet)"}


@router.get("/{build_id}/artifact", dependencies=[Depends(require_api_key)])
async def get_build_artifact_info(
    build_id: str, session: AsyncSession = Depends(get_session)
) -> dict[str, object]:
    record = await build_service.get_build(session, build_id)
    if record.status != "completed" or not record.download_url:
        raise NotFoundError("Artifact is not available for this build")
    return {
        "build_id": build_id,
        "download_url": record.download_url,
        "sha256": record.sha256,
        "size_bytes": record.artifact_size,
    }


@router.get("", response_model=list[BuildStatusResponse], dependencies=[Depends(require_api_key)])
async def list_builds(
    source: str | None = Query(default=None),
    status: str | None = Query(default=None),
    limit: int = Query(default=50, le=200),
    session: AsyncSession = Depends(get_session),
) -> list[BuildStatusResponse]:
    records = await build_service.list_builds(session, source=source, status=status, limit=limit)
    return [
        BuildStatusResponse(
            build_id=r.build_id,
            status=r.status,
            name=r.name,
            version=r.version,
            extension=r.extension,
            source=r.source,
            error_code=r.error_code,
            message=r.error_message,
            retryable=r.retryable,
            download_url=r.download_url,
            sha256=r.sha256,
            created_at=r.created_at,
            updated_at=r.updated_at,
            progress=r.progress or {},
        )
        for r in records
    ]
