"""Artifact metadata service: record, list, authorize, delete stored objects."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AuthenticationError, NotFoundError
from app.models.artifact import ArtifactRecord


def new_artifact_id() -> str:
    return f"art_{uuid.uuid4().hex[:24]}"


async def create_record(
    session: AsyncSession,
    *,
    owner: str,
    project_id: str | None,
    build_id: str,
    file_name: str,
    extension: str,
    mime_type: str,
    platform: str,
    format: str,
    size_bytes: int,
    storage_provider: str,
    storage_key: str,
    sha256: str,
    version: str,
    transfer_status: str = "pending",
    available: bool = False,
) -> ArtifactRecord:
    record = ArtifactRecord(
        artifact_id=new_artifact_id(),
        owner=owner,
        project_id=project_id,
        build_id=build_id,
        file_name=file_name,
        extension=extension,
        mime_type=mime_type,
        platform=platform,
        format=format,
        size_bytes=size_bytes,
        storage_provider=storage_provider,
        storage_key=storage_key,
        sha256=sha256,
        version=version,
        transfer_status=transfer_status,
        available=available,
    )
    session.add(record)
    await session.commit()
    return record


async def get_artifact(session: AsyncSession, artifact_id: str) -> ArtifactRecord:
    record = await session.get(ArtifactRecord, artifact_id)
    if record is None:
        raise NotFoundError(f"Artifact {artifact_id} not found")
    return record


async def artifact_for_build(session: AsyncSession, build_id: str) -> ArtifactRecord | None:
    result = await session.execute(
        select(ArtifactRecord).where(ArtifactRecord.build_id == build_id)
    )
    return result.scalars().first()


async def list_artifacts(
    session: AsyncSession,
    *,
    owner: str | None = None,
    project_id: str | None = None,
    build_id: str | None = None,
    available_only: bool = True,
    limit: int = 100,
) -> list[ArtifactRecord]:
    query = select(ArtifactRecord)
    if owner is not None:
        query = query.where(ArtifactRecord.owner == owner)
    if project_id is not None:
        query = query.where(ArtifactRecord.project_id == project_id)
    if build_id is not None:
        query = query.where(ArtifactRecord.build_id == build_id)
    if available_only:
        query = query.where(ArtifactRecord.available.is_(True))
    query = query.order_by(ArtifactRecord.created_at.desc()).limit(limit)
    result = await session.execute(query)
    return list(result.scalars().all())


def check_owner(record: ArtifactRecord, caller_owner: str | None) -> None:
    """Enforce per-owner isolation when API_KEY_OWNERS is configured."""
    if caller_owner is not None and record.owner != caller_owner:
        raise AuthenticationError("Artifact belongs to a different owner")


async def mark_deleted(session: AsyncSession, record: ArtifactRecord) -> ArtifactRecord:
    record.available = False
    record.transfer_status = "deleted"
    record.deleted_at = datetime.now(UTC)
    await session.commit()
    return record


async def orphan_keys(session: AsyncSession, stored_keys: list[str]) -> list[str]:
    """Return stored object keys that have no live artifact row (orphans)."""
    result = await session.execute(
        select(ArtifactRecord.storage_key).where(ArtifactRecord.available.is_(True))
    )
    live = {row[0] for row in result.all()}
    return [key for key in stored_keys if key not in live]
