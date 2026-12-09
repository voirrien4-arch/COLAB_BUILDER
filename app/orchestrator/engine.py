"""Build orchestration engine: drives the lifecycle through a selected backend,
persists state, stores artifacts and delivers callbacks."""

from __future__ import annotations

import asyncio
import logging
from datetime import UTC, datetime
from typing import Any

from app.backends.base import BuildBackend
from app.callbacks.sender import deliver_callback
from app.core.config import get_settings
from app.core.exceptions import BackendUnavailableError, BuilderError
from app.core.security import safe_filename
from app.models.base import get_session_factory
from app.orchestrator.artifacts import prepare_artifact
from app.orchestrator.errors import classify_error, unknown_error
from app.schemas.build import BuildCommandV1
from app.services import artifact_service, build_service
from app.storage.b2 import build_key, mime_for
from app.storage.base import get_storage, sha256_of

log = logging.getLogger(__name__)

_PROVIDER_STATUS_TO_STAGE = {
    "queued": "preparing",
    "running": "building",
    "success": "packaging",
}


class Orchestrator:
    def __init__(self, backend: BuildBackend | None = None) -> None:
        self._backend = backend

    def _resolve_backend(self) -> BuildBackend:
        if self._backend is None:
            raise BuilderError("Orchestrator requires a backend; none injected or configured")
        return self._backend

    async def run_build(self, build_id: str, command: BuildCommandV1) -> None:
        """Execute the full lifecycle for one queued build."""
        factory = get_session_factory()
        async with factory() as session:
            record = await build_service.get_build(session, build_id)
            try:
                backend = self._backend
                if backend is None:
                    from app.backends.factory import select_backend

                    backend = select_backend(command)
                await build_service.transition(session, record, "preparing", backend=backend.name)
                submission = await backend.submit_build(command, build_id)
                await build_service.transition(
                    session, record, "building", backend_run_id=submission.run_id
                )
                await self._poll(session, record, command, backend, submission.run_id)
            except BuilderError as exc:
                await self._fail(
                    session,
                    build_id,
                    exc.code,
                    exc.message,
                    retryable=isinstance(exc, BackendUnavailableError),
                )
            except Exception as exc:
                log.exception("unexpected orchestrator error", extra={"build_id": build_id})
                sig = classify_error(str(exc)) or unknown_error(str(exc))
                await self._fail(
                    session, build_id, sig.code, sig.causes[0], retryable=sig.retryable
                )

    async def _poll(self, session, record, command, backend, run_id: str) -> None:
        settings = get_settings()
        timeout = command.timeout_seconds or settings.BUILD_TIMEOUT_SECONDS
        deadline = asyncio.get_event_loop().time() + timeout
        while True:
            try:
                info = await backend.get_build_status(run_id, command.extension)
            except BackendUnavailableError as exc:
                # Transient provider or network errors must not turn the build
                # into a terminal failure: keep polling until the deadline.
                log.warning(
                    "provider status temporarily unavailable",
                    extra={"build_id": record.build_id, "reason": str(exc)},
                )
                if asyncio.get_event_loop().time() > deadline:
                    await self._fail(
                        session,
                        record.build_id,
                        "BACKEND_UNAVAILABLE",
                        str(exc),
                        retryable=True,
                    )
                    return
                await asyncio.sleep(15)
                continue
            if info.status == "success":
                await build_service.transition(session, record, "packaging")
                await self._deliver(session, record, command, backend, info.artifact_urls)
                return
            if info.status in {"failure", "cancelled"}:
                logs = ""
                try:
                    logs = await backend.get_logs(run_id)
                except Exception:
                    logs = ""
                sig = classify_error(logs or str(info.details)) or unknown_error(str(info.details))
                await self._fail(
                    session,
                    record.build_id,
                    sig.code,
                    "; ".join(sig.causes),
                    retryable=sig.retryable,
                    logs=logs,
                )
                return
            if asyncio.get_event_loop().time() > deadline:
                await self._fail(
                    session,
                    record.build_id,
                    "BUILD_TIMEOUT",
                    "Build exceeded the configured timeout",
                    retryable=True,
                )
                return
            await asyncio.sleep(15)

    async def _deliver(self, session, record, command, backend, artifact_urls: list[str]) -> None:
        if not artifact_urls:
            await self._fail(
                session,
                record.build_id,
                "ARTIFACT_MISSING",
                "Build succeeded but produced no downloadable artifact",
            )
            return
        try:
            data = await backend.download_artifact(artifact_urls[0])
        except BuilderError as exc:
            # Artifact URLs are temporary and downloads can hit transient
            # network failures; mark these retryable instead of losing a
            # successful compilation.
            await self._fail(session, record.build_id, exc.code, exc.message, retryable=True)
            return
        if data:
            data, delivered_extension = prepare_artifact(data, command.extension)
        if not data or len(data) < 16:
            await self._fail(
                session,
                record.build_id,
                "ARTIFACT_INVALID",
                "Downloaded artifact is empty or too small",
            )
            return
        checksum = sha256_of(data)
        filename = safe_filename(f"{record.name}-{record.version}", delivered_extension)
        storage = get_storage()
        platform = command.targets[0] if command.targets else "other"
        owner = record.source or "anonymous"
        if storage.name == "b2":
            key = build_key(
                platform=platform,
                fmt=delivered_extension,
                owner=owner,
                project_id=record.project_id,
                build_id=record.build_id,
                filename=filename,
            )
        else:
            key = f"{record.build_id}/{filename}"
        await build_service.transition(session, record, "uploading")
        try:
            url = await storage.put(key, data, mime_for(filename))
        except BuilderError as exc:
            # Never mark the artifact available when the durable upload failed.
            await self._fail(
                session,
                record.build_id,
                "STORAGE_UPLOAD_FAILED",
                str(exc),
                retryable=True,
            )
            return
        await artifact_service.create_record(
            session,
            owner=owner,
            project_id=record.project_id,
            build_id=record.build_id,
            file_name=filename,
            extension=delivered_extension,
            mime_type=mime_for(filename),
            platform=platform,
            format=delivered_extension,
            size_bytes=len(data),
            storage_provider=storage.name,
            storage_key=key,
            sha256=checksum,
            version=record.version,
            transfer_status="completed",
            available=True,
        )
        await build_service.transition(
            session,
            record,
            "completed",
            artifact_path=key,
            download_url=url,
            sha256=checksum,
            artifact_size=len(data),
        )
        await self._notify(
            session,
            record,
            command,
            event="build.completed",
            extra={
                "download_url": url,
                "sha256": checksum,
                "artifact_extension": delivered_extension,
                "created_at": datetime.now(UTC).isoformat(),
            },
        )
        log.info("build completed", extra={"build_id": record.build_id})

    async def _fail(
        self,
        session,
        build_id: str,
        code: str,
        message: str,
        *,
        retryable: bool = False,
        logs: str = "",
    ) -> None:
        record = await build_service.get_build(session, build_id)
        await build_service.mark_failed(
            session, record, error_code=code, message=message, retryable=retryable
        )
        command = BuildCommandV1.model_validate(record.command_json)
        await self._notify(
            session,
            record,
            command,
            event="build.failed",
            extra={
                "error_code": code,
                "message": message,
                "retryable": retryable,
            },
        )

    async def _notify(self, session, record, command, *, event: str, extra: dict[str, Any]) -> None:
        if not command.callback_url:
            return
        payload = {
            "event": event,
            "build_id": record.build_id,
            "source": record.source,
            "status": record.status,
            "name": record.name,
            "version": record.version,
            "extension": record.extension,
            **extra,
        }
        delivered = await deliver_callback(command.callback_url, payload)
        if not delivered:
            log.warning(
                "callback delivery failed", extra={"build_id": record.build_id, "event": event}
            )
