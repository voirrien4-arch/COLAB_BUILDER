"""API tests for /api/v1/artifacts, /storage/health and per-owner isolation."""

from __future__ import annotations

import hashlib

import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.models.base import get_session_factory, init_db
from app.services import artifact_service


async def _seed(owner: str = "ColabAI", build_id: str = "build_api_1") -> dict:
    await init_db()
    factory = get_session_factory()
    payload = b"artifact-payload-123"
    async with factory() as session:
        record = await artifact_service.create_record(
            session,
            owner=owner,
            project_id="proj-1",
            build_id=build_id,
            file_name="Demo-1.0.0.apk",
            extension="apk",
            mime_type="application/vnd.android.package-archive",
            platform="android",
            format="apk",
            size_bytes=len(payload),
            storage_provider="local",
            storage_key=f"{build_id}/Demo-1.0.0.apk",
            sha256=hashlib.sha256(payload).hexdigest(),
            version="1.0.0",
            transfer_status="completed",
            available=True,
        )
        return {"artifact_id": record.artifact_id, "sha256": record.sha256}


def test_artifacts_require_api_key(client: TestClient):
    assert client.get("/api/v1/artifacts").status_code == 401
    assert client.get("/api/v1/storage/health").status_code == 401


@pytest.mark.asyncio
async def test_list_get_download_delete(client: TestClient, api_headers):
    seeded = await _seed()
    aid = seeded["artifact_id"]

    listing = client.get("/api/v1/artifacts", headers=api_headers)
    assert listing.status_code == 200
    body = listing.json()
    assert body["count"] >= 1
    assert any(a["artifact_id"] == aid for a in body["artifacts"])

    one = client.get(f"/api/v1/artifacts/{aid}", headers=api_headers)
    assert one.status_code == 200
    assert one.json()["sha256"] == seeded["sha256"]
    assert one.json()["platform"] == "android"

    missing = client.get("/api/v1/artifacts/art_nope", headers=api_headers)
    assert missing.status_code == 404

    dl = client.get(f"/api/v1/artifacts/{aid}/download", headers=api_headers)
    assert dl.status_code == 200
    assert dl.json()["url"].startswith("http://testserver/api/v1/artifacts/")

    deleted = client.delete(f"/api/v1/artifacts/{aid}", headers=api_headers)
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] is True

    again = client.delete(f"/api/v1/artifacts/{aid}", headers=api_headers)
    assert again.status_code == 410

    gone = client.get(f"/api/v1/artifacts/{aid}", headers=api_headers)
    assert gone.status_code == 200  # row kept for audit
    assert gone.json()["available"] is False


def test_storage_health_local(client: TestClient, api_headers):
    resp = client.get("/api/v1/storage/health", headers=api_headers)
    assert resp.status_code == 200
    body = resp.json()
    assert body["healthy"] is True
    assert body["provider"] == "local"
    assert body["url_ttl_seconds"] > 0


@pytest.mark.asyncio
async def test_owner_isolation_with_api_key_owners(monkeypatch, tmp_path):
    """With API_KEY_OWNERS set, a key bound to owner A cannot touch owner B's artifacts."""
    monkeypatch.setenv("API_KEYS", "key-alice,key-bob")
    monkeypatch.setenv("API_KEY_OWNERS", "key-alice=alice,key-bob=bob")
    monkeypatch.setenv("STORAGE_DIR", str(tmp_path / "art"))
    monkeypatch.setenv("DOWNLOAD_URL_BASE", "http://testserver")
    get_settings.cache_clear()

    alice_art = await _seed(owner="alice", build_id="build_alice")
    await _seed(owner="bob", build_id="build_bob")

    from app.main import create_app

    app = create_app()
    with TestClient(app) as c:
        alice_headers = {"X-API-Key": "key-alice"}
        bob_headers = {"X-API-Key": "key-bob"}

        # listing is scoped to the caller's owner
        listing = c.get("/api/v1/artifacts", headers=alice_headers).json()
        assert listing["count"] == 1
        assert listing["artifacts"][0]["owner"] == "alice"

        # direct access to another owner's artifact is forbidden
        assert (
            c.get(f"/api/v1/artifacts/{alice_art['artifact_id']}", headers=bob_headers).status_code
            == 403
        )
        assert (
            c.get(
                f"/api/v1/artifacts/{alice_art['artifact_id']}/download", headers=bob_headers
            ).status_code
            == 403
        )
        assert (
            c.delete(
                f"/api/v1/artifacts/{alice_art['artifact_id']}", headers=bob_headers
            ).status_code
            == 403
        )

        # asking for another owner explicitly is forbidden too
        assert (
            c.get("/api/v1/artifacts", params={"owner": "bob"}, headers=alice_headers).status_code
            == 403
        )

        # the rightful owner still has full access
        assert (
            c.get(
                f"/api/v1/artifacts/{alice_art['artifact_id']}", headers=alice_headers
            ).status_code
            == 200
        )
    get_settings.cache_clear()
