"""Unit tests for callback delivery and artifact storage."""

import hashlib
import json

import httpx
import pytest

from app.callbacks.sender import deliver_callback
from app.storage.base import LocalArtifactStorage, get_storage, sha256_of


@pytest.mark.asyncio
async def test_callback_delivery_and_signature(monkeypatch):
    monkeypatch.setenv("CALLBACK_SECRET", "s3cret")
    monkeypatch.setenv("CALLBACK_MAX_ATTEMPTS", "2")
    from app.core.config import get_settings

    get_settings.cache_clear()
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["headers"] = dict(request.headers)
        seen["body"] = request.read()
        return httpx.Response(200)

    ok = await deliver_callback(
        "https://example.com/hook",
        {"event": "build.completed", "build_id": "b1"},
        client=httpx.AsyncClient(transport=httpx.MockTransport(handler)),
    )
    assert ok is True
    assert seen["headers"]["x-builder-signature"].startswith("sha256=")
    payload = json.loads(seen["body"])
    assert payload["build_id"] == "b1"
    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_callback_retries_then_fails(monkeypatch):
    monkeypatch.setenv("CALLBACK_MAX_ATTEMPTS", "2")
    from app.core.config import get_settings

    get_settings.cache_clear()
    attempts = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        attempts["n"] += 1
        return httpx.Response(500)

    ok = await deliver_callback(
        "https://example.com/hook",
        {"event": "x"},
        client=httpx.AsyncClient(transport=httpx.MockTransport(handler)),
    )
    assert ok is False
    assert attempts["n"] == 2
    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_callback_ssrf_rejected():
    ok = await deliver_callback("http://127.0.0.1:9/hook", {"event": "x"})
    assert ok is False


@pytest.mark.asyncio
async def test_local_storage_roundtrip(tmp_path, monkeypatch):
    monkeypatch.setenv("STORAGE_DIR", str(tmp_path / "art"))
    monkeypatch.setenv("DOWNLOAD_URL_BASE", "http://localhost:8000")
    from app.core.config import get_settings

    get_settings.cache_clear()
    storage = get_storage()
    assert isinstance(storage, LocalArtifactStorage)
    data = b"fake-apk-bytes"
    url = await storage.put("b1/app.apk", data)
    assert url.endswith("/api/v1/artifacts/b1/app.apk")
    assert await storage.get("b1/app.apk") == data
    assert sha256_of(data) == hashlib.sha256(data).hexdigest()
    from app.core.exceptions import BackendUnavailableError

    with pytest.raises(BackendUnavailableError):
        await storage.put("../escape.apk", data)
    get_settings.cache_clear()
