"""Artifact management API: list, presigned download, delete, storage health.

All routes require a valid client API key. When API_KEY_OWNERS is configured,
per-owner isolation is enforced: an owner can only see, download or delete
their own artifacts. B2 objects stay private; downloads are short-lived
presigned URLs generated server-side.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies.auth import require_api_key_owner
from app.core.config import get_settings
from app.core.exceptions import AuthenticationError, BackendUnavailableError, NotFoundError
from app.models.base import get_session
from app.services import artifact_service
from app.storage.b2 import B2ArtifactStorage
from app.storage.base import get_storage

router = APIRouter(tags=["artifacts"])


def _serialize(record) -> dict:
    return {
        "artifact_id": record.artifact_id,
        "owner": record.owner,
        "project_id": record.project_id,
        "build_id": record.build_id,
        "file_name": record.file_name,
        "extension": record.extension,
        "mime_type": record.mime_type,
        "platform": record.platform,
        "format": record.format,
        "size_bytes": record.size_bytes,
        "storage_provider": record.storage_provider,
        "sha256": record.sha256,
        "version": record.version,
        "transfer_status": record.transfer_status,
        "available": record.available,
        "created_at": record.created_at.isoformat() if record.created_at else None,
    }


@router.get("/artifacts")
async def list_artifacts(
    auth: tuple[str, str | None] = Depends(require_api_key_owner),
    session: AsyncSession = Depends(get_session),
    owner: str | None = Query(default=None),
    project_id: str | None = Query(default=None),
    build_id: str | None = Query(default=None),
    limit: int = Query(default=100, le=500),
):
    _key, caller_owner = auth
    if caller_owner is not None:
        if owner is not None and owner != caller_owner:
            raise HTTPException(status_code=403, detail="Cannot list another owner's artifacts")
        owner = caller_owner
    records = await artifact_service.list_artifacts(
        session, owner=owner, project_id=project_id, build_id=build_id, limit=limit
    )
    return {"artifacts": [_serialize(r) for r in records], "count": len(records)}


@router.get("/artifacts/{artifact_id}")
async def get_artifact(
    artifact_id: str,
    auth: tuple[str, str | None] = Depends(require_api_key_owner),
    session: AsyncSession = Depends(get_session),
):
    _key, caller_owner = auth
    try:
        record = await artifact_service.get_artifact(session, artifact_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    try:
        artifact_service.check_owner(record, caller_owner)
    except AuthenticationError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    return _serialize(record)


@router.get("/artifacts/{artifact_id}/download")
async def download_artifact(
    artifact_id: str,
    auth: tuple[str, str | None] = Depends(require_api_key_owner),
    session: AsyncSession = Depends(get_session),
):
    """Return a short-lived presigned URL (B2/S3) or the local URL; the object
    itself is never exposed without a valid API key."""
    _key, caller_owner = auth
    try:
        record = await artifact_service.get_artifact(session, artifact_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    try:
        artifact_service.check_owner(record, caller_owner)
    except AuthenticationError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    if not record.available:
        raise HTTPException(status_code=410, detail="Artifact is not available")
    storage = get_storage()
    settings = get_settings()
    if isinstance(storage, B2ArtifactStorage):
        return {
            "artifact_id": record.artifact_id,
            "file_name": record.file_name,
            "sha256": record.sha256,
            "size_bytes": record.size_bytes,
            "url": storage.presigned_get(record.storage_key),
            "expires_in_seconds": settings.STORAGE_URL_TTL_SECONDS,
            "expires_at": storage.presigned_get_expiry(),
        }
    base = settings.DOWNLOAD_URL_BASE.rstrip("/")
    return {
        "artifact_id": record.artifact_id,
        "file_name": record.file_name,
        "sha256": record.sha256,
        "size_bytes": record.size_bytes,
        "url": f"{base}/api/v1/artifacts/{record.storage_key}",
    }


@router.delete("/artifacts/{artifact_id}")
async def delete_artifact(
    artifact_id: str,
    auth: tuple[str, str | None] = Depends(require_api_key_owner),
    session: AsyncSession = Depends(get_session),
):
    """Delete the stored object (B2 delete_object, incl. versions) and mark the
    artifact unavailable. The DB row is kept for history/audit."""
    _key, caller_owner = auth
    try:
        record = await artifact_service.get_artifact(session, artifact_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    try:
        artifact_service.check_owner(record, caller_owner)
    except AuthenticationError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    if not record.available:
        raise HTTPException(status_code=410, detail="Artifact already deleted")
    storage = get_storage()
    removed = True
    if isinstance(storage, B2ArtifactStorage):
        try:
            removed = await storage.delete(record.storage_key)
        except BackendUnavailableError as exc:
            raise HTTPException(status_code=502, detail=f"B2 delete failed: {exc}") from exc
    await artifact_service.mark_deleted(session, record)
    return {"artifact_id": record.artifact_id, "deleted": True, "object_existed": removed}


@router.get("/storage/health")
async def storage_health(
    _auth: tuple[str, str | None] = Depends(require_api_key_owner),
):
    """Storage health: for B2 this performs a real head_bucket against the
    configured bucket (credentials never leave the server)."""
    storage = get_storage()
    health = await storage.health()
    settings = get_settings()
    return {
        **health,
        "max_upload_mb": settings.STORAGE_MAX_UPLOAD_MB,
        "url_ttl_seconds": settings.STORAGE_URL_TTL_SECONDS,
        "multipart_threshold_mb": settings.STORAGE_MULTIPART_THRESHOLD_MB,
        "max_concurrent_uploads": settings.STORAGE_MAX_CONCURRENT_UPLOADS,
        "retry_attempts": settings.STORAGE_RETRY_ATTEMPTS,
    }
