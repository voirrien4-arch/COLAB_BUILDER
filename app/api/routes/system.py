"""Health, artifact download and misc system routes."""

from __future__ import annotations

import os

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse

from app import __version__
from app.api.dependencies.auth import require_api_key
from app.core.config import get_settings
from app.memory.memory_service import MemoryService
from app.schemas.responses import HealthResponse
from app.storage.base import get_storage

router = APIRouter(tags=["system"])


@router.get("/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    settings = get_settings()
    memory = await MemoryService().health()
    storage = await get_storage().health()
    return HealthResponse(
        status="ok",
        version=__version__,
        backend="github_actions" if settings.GITHUB_TOKEN else "none-configured",
        memory_provider=str(memory.get("provider", "unknown")),
        storage_provider=str(storage.get("provider", "unknown")),
    )


@router.get("/artifacts/{key:path}", dependencies=[Depends(require_api_key)])
async def download_artifact(key: str) -> FileResponse:
    """Serve a locally stored artifact. key is validated against path traversal."""
    settings = get_settings()
    if settings.STORAGE_PROVIDER != "local":
        raise HTTPException(status_code=404, detail="Artifacts are served by object storage")
    if ".." in key or key.startswith("/") or key.startswith("\\") or not key:
        raise HTTPException(status_code=404, detail="Artifact not found")
    base = os.path.realpath(settings.STORAGE_DIR)
    target = os.path.realpath(os.path.join(base, key))
    if not target.startswith(base + os.sep) or not os.path.isfile(target):
        raise HTTPException(status_code=404, detail="Artifact not found")
    return FileResponse(target, filename=os.path.basename(target))
