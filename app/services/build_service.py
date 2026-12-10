"""Build persistence and lifecycle state machine."""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.core.security import new_token
from app.models.build import BuildRecord
from app.schemas.build import BuildCommandV1

log = logging.getLogger(__name__)

# Allowed forward transitions of the build lifecycle.
TRANSITIONS: dict[str, set[str]] = {
    "queued": {"preparing", "cancelled", "failed"},
    "preparing": {"building", "failed", "cancelled"},
    "building": {"packaging", "failed", "cancelled"},
    "packaging": {"uploading", "failed", "cancelled"},
    "uploading": {"completed", "failed", "cancelled"},
    "completed": set(),
    "failed": {"queued"},  # explicit retry re-queues
    "cancelled": set(),
}

TERMINAL_STATES = {"completed", "failed", "cancelled"}

# In-flight stages: a restart while a build sits here leaves it stuck, because
# the in-process queue does not survive the process boundary.
ACTIVE_STATES = ("preparing", "building", "packaging", "uploading")


def _utcnow() -> datetime:
    return datetime.now(UTC)


async def create_build(
    session: AsyncSession, command: BuildCommandV1, idempotency_key: str | None
) -> tuple[BuildRecord, bool]:
    """Insert a build; returns (record, replayed). Honors idempotency keys."""
    if idempotency_key:
        existing = await session.execute(
            select(BuildRecord).where(BuildRecord.idempotency_key == idempotency_key)
        )
        record = existing.scalar_one_or_none()
        if record is not None:
            return record, True
    record = BuildRecord(
        build_id=new_token("build"),
        idempotency_key=idempotency_key,
        source_request_id=command.source_request_id,
        project_id=command.project_id,
        name=command.name,
        version=command.version,
        creator_name=command.creator_name,
        source=command.source,
        extension=command.extension,
        targets=list(command.targets),
        framework=command.framework,
        build_method=command.build_method,
        priority=command.priority,
        timeout_seconds=command.timeout_seconds,
        status="queued",
        command_json=command.normalized(),
        progress={"stage": "queued"},
    )
    session.add(record)
    await session.commit()
    await session.refresh(record)
    log.info("build queued", extra={"build_id": record.build_id, "source": record.source})
    return record, False


async def get_build(session: AsyncSession, build_id: str) -> BuildRecord:
    record = await session.get(BuildRecord, build_id)
    if record is None:
        raise NotFoundError(f"Build {build_id} not found")
    return record


async def list_builds(
    session: AsyncSession, *, source: str | None = None, status: str | None = None, limit: int = 50
) -> list[BuildRecord]:
    stmt = select(BuildRecord).order_by(BuildRecord.created_at.desc()).limit(min(limit, 200))
    if source:
        stmt = stmt.where(BuildRecord.source == source)
    if status:
        stmt = stmt.where(BuildRecord.status == status)
    result = await session.execute(stmt)
    return list(result.scalars().all())


async def transition(
    session: AsyncSession, record: BuildRecord, new_status: str, **fields: Any
) -> BuildRecord:
    """Move a build to a new status, enforcing the lifecycle graph."""
    current = record.status
    if new_status == current:
        return record
    allowed = TRANSITIONS.get(current, set())
    if new_status not in allowed:
        raise ConflictError(f"Illegal build transition {current} -> {new_status}")
    record.status = new_status
    record.updated_at = _utcnow()
    progress = dict(record.progress or {})
    progress["stage"] = new_status
    progress["updated_at"] = record.updated_at.isoformat()
    record.progress = progress
    for key, value in fields.items():
        setattr(record, key, value)
    await session.commit()
    await session.refresh(record)
    log.info(
        "build transition",
        extra={"build_id": record.build_id, "source": record.source},
    )
    return record


async def mark_failed(
    session: AsyncSession,
    record: BuildRecord,
    *,
    error_code: str,
    message: str,
    retryable: bool = False,
) -> BuildRecord:
    return await transition(
        session,
        record,
        "failed",
        error_code=error_code,
        error_message=message,
        retryable=retryable,
    )


async def cancel_build(session: AsyncSession, record: BuildRecord) -> BuildRecord:
    if record.status in TERMINAL_STATES:
        raise ConflictError(f"Build is already in terminal state {record.status}")
    return await transition(session, record, "cancelled")


async def recover_after_restart(session: AsyncSession) -> list[BuildRecord]:
    """Recover persisted state after a process restart.

    Builds still ``queued`` never started and are returned so the caller can
    re-enqueue them. Builds caught mid-flight (preparing/building/packaging/
    uploading) cannot be resumed by the in-process worker, so they are marked
    failed with a retryable ``INTERRUPTED_BY_RESTART`` code.
    """
    recovered = await list_builds(session, status="queued", limit=200)
    result = await session.execute(select(BuildRecord).where(BuildRecord.status.in_(ACTIVE_STATES)))
    for record in result.scalars().all():
        await mark_failed(
            session,
            record,
            error_code="INTERRUPTED_BY_RESTART",
            message="Build was interrupted by a server restart and can be retried",
            retryable=True,
        )
        log.warning("build interrupted by restart", extra={"build_id": record.build_id})
    return recovered
