"""End-to-end orchestrator test: queued -> completed with stored artifact + callback."""

import hashlib
import json
import zipfile
from io import BytesIO

import httpx
import pytest

from app.backends.base import BuildBackend, BuildStatusInfo, BuildSubmission
from app.models.base import get_session_factory, init_db
from app.orchestrator.engine import Orchestrator
from app.schemas.build import BuildCommandV1
from app.services import build_service


class _FakeBackend(BuildBackend):
    name = "fake"

    async def submit_build(self, command, build_id: str) -> BuildSubmission:
        return BuildSubmission(run_id="run-x", backend=self.name)

    async def get_build_status(
        self, run_id: str, requested_extension: str | None = None
    ) -> BuildStatusInfo:
        return BuildStatusInfo(status="success", artifact_urls=["https://fake.test/a.apk"])

    async def cancel_build(self, run_id: str) -> bool:
        return True

    async def download_artifact(self, artifact_url: str) -> bytes:
        return b"PK-fake-apk-payload" * 10

    async def get_backend_health(self) -> dict:
        return {"healthy": True}


@pytest.mark.asyncio
async def test_full_lifecycle_completes(monkeypatch, tmp_path):
    monkeypatch.setenv("STORAGE_DIR", str(tmp_path / "art"))
    monkeypatch.setenv("DOWNLOAD_URL_BASE", "http://testserver")
    from app.core.config import get_settings

    get_settings.cache_clear()

    callbacks = []

    def handler(request: httpx.Request) -> httpx.Response:
        callbacks.append((dict(request.headers), request.read()))
        return httpx.Response(200)

    # patch the callback HTTP client
    import app.callbacks.sender as sender

    real_async_client = httpx.AsyncClient

    class PatchedClient(real_async_client):  # type: ignore[misc, valid-type]
        def __init__(self, *a, **kw):
            kw["transport"] = httpx.MockTransport(handler)
            super().__init__(*a, **kw)

    monkeypatch.setattr(sender.httpx, "AsyncClient", PatchedClient)

    command = BuildCommandV1.model_validate(
        {
            "name": "E2E",
            "version": "1.0.0",
            "extension": "apk",
            "prompt_value": "end to end test",
            "callback_url": "https://example.com/cb",
        }
    )
    await init_db()
    factory = get_session_factory()
    async with factory() as session:
        record, _ = await build_service.create_build(session, command, "e2e-1")
        build_id = record.build_id

    await Orchestrator(backend=_FakeBackend()).run_build(build_id, command)

    async with factory() as session:
        record = await build_service.get_build(session, build_id)
        assert record.status == "completed"
        assert record.download_url and "/api/v1/artifacts/" in record.download_url
        assert record.sha256 == hashlib.sha256(b"PK-fake-apk-payload" * 10).hexdigest()
        assert record.artifact_size == len(b"PK-fake-apk-payload" * 10)
    assert callbacks, "callback should have been delivered"
    headers, body = callbacks[0]
    assert headers["x-builder-signature"].startswith("sha256=")
    payload = json.loads(body)
    assert payload["event"] == "build.completed"
    assert payload["build_id"] == build_id
    assert payload["artifact_extension"] == "apk"
    get_settings.cache_clear()


class _ZipBackend(_FakeBackend):
    async def download_artifact(self, artifact_url: str) -> bytes:
        buffer = BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            archive.writestr("app-release.apk", b"real-apk-payload")
        return buffer.getvalue()


@pytest.mark.asyncio
async def test_github_zip_is_unwrapped_before_storage(monkeypatch, tmp_path):
    monkeypatch.setenv("STORAGE_DIR", str(tmp_path / "art"))
    monkeypatch.setenv("DOWNLOAD_URL_BASE", "http://testserver")
    from app.core.config import get_settings

    get_settings.cache_clear()
    command = BuildCommandV1.model_validate(
        {"name": "Zip E2E", "version": "1.0.0", "extension": "apk", "prompt_value": "zip"}
    )
    await init_db()
    factory = get_session_factory()
    async with factory() as session:
        record, _ = await build_service.create_build(session, command, "e2e-zip-1")
        build_id = record.build_id

    await Orchestrator(backend=_ZipBackend()).run_build(build_id, command)

    async with factory() as session:
        record = await build_service.get_build(session, build_id)
        assert record.status == "completed"
        assert record.artifact_path.endswith(".apk")
        assert record.sha256 == hashlib.sha256(b"real-apk-payload").hexdigest()
        assert record.artifact_size == len(b"real-apk-payload")
        stored = tmp_path / "art" / record.artifact_path
        assert stored.read_bytes() == b"real-apk-payload"
    get_settings.cache_clear()
