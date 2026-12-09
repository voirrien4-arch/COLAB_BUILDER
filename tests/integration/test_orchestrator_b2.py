"""Orchestrator integration with the B2 storage provider (in-memory fake client).

Proves the post-build flow: download -> sha256 -> B2 key layout -> upload ->
verify -> artifacts row (available only after upload success) -> completed.
Also proves a failed B2 upload fails the build and never marks it available.
"""

from __future__ import annotations

import hashlib

import pytest
from botocore.exceptions import ClientError

from app.backends.base import BuildStatusInfo, BuildSubmission
from app.core.config import get_settings
from app.models.base import get_session_factory, init_db
from app.orchestrator import engine as engine_module
from app.orchestrator.engine import Orchestrator
from app.schemas.build import BuildCommandV1
from app.services import artifact_service, build_service
from app.storage.b2 import B2ArtifactStorage
from tests.unit.test_b2_storage import FakeB2Client


class _FakeBackend:
    name = "fake"

    async def submit_build(self, command, build_id: str) -> BuildSubmission:
        return BuildSubmission(run_id="run-b2", backend=self.name)

    async def get_build_status(
        self, run_id: str, requested_extension: str | None = None
    ) -> BuildStatusInfo:
        return BuildStatusInfo(status="success", artifact_urls=["https://fake.test/a.apk"])

    async def cancel_build(self, run_id: str) -> bool:
        return True

    async def download_artifact(self, artifact_url: str) -> bytes:
        return b"PK-fake-b2-apk" * 8

    async def get_backend_health(self) -> dict:
        return {"healthy": True}


@pytest.fixture()
def b2_env(monkeypatch):
    monkeypatch.setenv("STORAGE_PROVIDER", "b2")
    monkeypatch.setenv("B2_ENDPOINT", "https://s3.us-east-005.backblazeb2.com")
    monkeypatch.setenv("B2_REGION", "us-east-005")
    monkeypatch.setenv("B2_BUCKET", "ColabAI1")
    monkeypatch.setenv("B2_ACCESS_KEY_ID", "fake-key-id")
    monkeypatch.setenv("B2_SECRET_ACCESS_KEY", "fake-secret")
    monkeypatch.setenv("STORAGE_RETRY_ATTEMPTS", "2")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


async def _make_build(command: BuildCommandV1, idempotency: str) -> str:
    await init_db()
    factory = get_session_factory()
    async with factory() as session:
        record, _ = await build_service.create_build(session, command, idempotency)
        return record.build_id


@pytest.mark.asyncio
async def test_build_delivers_to_b2_and_records_artifact(b2_env, monkeypatch):
    fake = FakeB2Client()
    storage = B2ArtifactStorage(client=fake)
    monkeypatch.setattr(engine_module, "get_storage", lambda: storage)

    command = BuildCommandV1.model_validate(
        {
            "name": "B2 App",
            "version": "2.1.0",
            "source": "ColabAI",
            "extension": "apk",
            "targets": ["android"],
            "prompt_value": "b2 delivery test",
        }
    )
    build_id = await _make_build(command, "b2-e2e-1")

    await Orchestrator(backend=_FakeBackend()).run_build(build_id, command)

    factory = get_session_factory()
    async with factory() as session:
        record = await build_service.get_build(session, build_id)
        assert record.status == "completed"
        payload = b"PK-fake-b2-apk" * 8
        assert record.sha256 == hashlib.sha256(payload).hexdigest()
        assert record.download_url.startswith("https://s3.us-east-005.backblazeb2.com/ColabAI1/")
        assert "X-Amz-Signature=" in record.download_url
        art = await artifact_service.artifact_for_build(session, build_id)
        assert art is not None
        assert art.available is True
        assert art.transfer_status == "completed"
        assert art.storage_provider == "b2"
        assert art.platform == "android"
        assert art.format == "apk"
        assert art.mime_type == "application/vnd.android.package-archive"
        assert art.owner == "ColabAI"
        # ColabAI/<platform>/<format>/<owner>/<project>/<build>/<file>
        assert art.storage_key.startswith("ColabAI/android/apk/ColabAI/")
        assert art.storage_key.endswith(f"/{build_id}/B2_App-2.1.0.apk")
        assert fake.objects[art.storage_key] == payload


@pytest.mark.asyncio
async def test_failed_b2_upload_fails_build_without_available_artifact(b2_env, monkeypatch):
    fake = FakeB2Client()
    # every upload attempt fails with a persistent (non-transient) error
    for _ in range(10):
        fake.fail_next.append(
            ClientError({"Error": {"Code": "AccessDenied", "Message": "denied"}}, "PutObject")
        )
    storage = B2ArtifactStorage(client=fake)
    monkeypatch.setattr(engine_module, "get_storage", lambda: storage)

    command = BuildCommandV1.model_validate(
        {
            "name": "B2 Fail",
            "version": "1.0.0",
            "source": "ColabAI",
            "extension": "apk",
            "targets": ["android"],
            "prompt_value": "upload failure test",
        }
    )
    build_id = await _make_build(command, "b2-e2e-fail")

    await Orchestrator(backend=_FakeBackend()).run_build(build_id, command)

    factory = get_session_factory()
    async with factory() as session:
        record = await build_service.get_build(session, build_id)
        assert record.status == "failed"
        assert record.error_code == "STORAGE_UPLOAD_FAILED"
        art = await artifact_service.artifact_for_build(session, build_id)
        assert art is None  # nothing recorded as available
        assert fake.objects == {}
