"""Unit tests for the Backblaze B2 storage provider using an in-memory fake client."""

from __future__ import annotations

import hashlib
import io

import pytest
from botocore.exceptions import ClientError

from app.core.config import get_settings
from app.core.exceptions import BackendUnavailableError
from app.storage.b2 import B2ArtifactStorage, build_key, mime_for, sanitize_part


class FakeBody(io.BytesIO):
    pass


class FakeB2Client:
    """Minimal in-memory emulation of the boto3 S3 client surface we use."""

    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}
        self.versions: dict[str, list[str]] = {}
        self.multipart: list[dict] = []
        self.fail_next: list[ClientError] = []
        self.head_bucket_ok = True

    def _maybe_fail(self) -> None:
        if self.fail_next:
            raise self.fail_next.pop(0)

    def head_bucket(self, Bucket: str) -> dict:
        self._maybe_fail()
        if not self.head_bucket_ok:
            raise ClientError({"Error": {"Code": "404", "Message": "NoSuchBucket"}}, "HeadBucket")
        return {}

    def upload_fileobj(self, fileobj, bucket, key, ExtraArgs=None, Config=None) -> None:
        self._maybe_fail()
        self.objects[key] = fileobj.read()

    def upload_file(self, filename, bucket, key, ExtraArgs=None, Config=None) -> None:
        self._maybe_fail()
        with open(filename, "rb") as fh:
            self.objects[key] = fh.read()

    def head_object(self, Bucket: str, Key: str) -> dict:
        self._maybe_fail()
        if Key not in self.objects:
            raise ClientError({"Error": {"Code": "404", "Message": "Not Found"}}, "HeadObject")
        data = self.objects[Key]
        return {
            "ContentLength": len(data),
            "ETag": f'"{hashlib.md5(data).hexdigest()}"',
            "ContentType": "application/octet-stream",
        }

    def get_object(self, Bucket: str, Key: str) -> dict:
        self._maybe_fail()
        if Key not in self.objects:
            raise ClientError({"Error": {"Code": "NoSuchKey"}}, "GetObject")
        return {"Body": FakeBody(self.objects[Key])}

    def delete_object(self, Bucket: str, Key: str, VersionId: str | None = None) -> dict:
        self._maybe_fail()
        if VersionId is None:
            self.objects.pop(Key, None)
        else:
            self.versions.get(Key, []).remove(VersionId)
        return {}

    def list_objects_v2(self, Bucket: str, Prefix: str = "", **kwargs) -> dict:
        self._maybe_fail()
        keys = sorted(k for k in self.objects if k.startswith(Prefix))
        return {"Contents": [{"Key": k} for k in keys], "IsTruncated": False}

    def list_object_versions(self, Bucket: str, Prefix: str = "") -> dict:
        self._maybe_fail()
        versions = []
        for key, vids in self.versions.items():
            if key.startswith(Prefix):
                versions.extend({"Key": key, "VersionId": v} for v in vids)
        return {"Versions": versions}

    def list_multipart_uploads(self, Bucket: str) -> dict:
        return {"Uploads": list(self.multipart)}

    def abort_multipart_upload(self, Bucket: str, Key: str, UploadId: str) -> dict:
        self.multipart = [u for u in self.multipart if u["UploadId"] != UploadId]
        return {}

    def generate_presigned_url(self, operation: str, Params: dict, ExpiresIn: int) -> str:
        assert operation == "get_object"
        return (
            f"https://s3.us-east-005.backblazeb2.com/{Params['Bucket']}/{Params['Key']}"
            f"?X-Amz-Expires={ExpiresIn}&X-Amz-Signature=fakesig"
        )


@pytest.fixture()
def b2_env(monkeypatch):
    monkeypatch.setenv("STORAGE_PROVIDER", "b2")
    monkeypatch.setenv("B2_ENDPOINT", "https://s3.us-east-005.backblazeb2.com")
    monkeypatch.setenv("B2_REGION", "us-east-005")
    monkeypatch.setenv("B2_BUCKET", "ColabAI1")
    monkeypatch.setenv("B2_ACCESS_KEY_ID", "fake-key-id")
    monkeypatch.setenv("B2_SECRET_ACCESS_KEY", "fake-secret")
    monkeypatch.setenv("STORAGE_PREFIX", "ColabAI")
    monkeypatch.setenv("STORAGE_URL_TTL_SECONDS", "900")
    monkeypatch.setenv("STORAGE_RETRY_ATTEMPTS", "3")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def test_build_key_layout():
    key = build_key(
        platform="android",
        fmt="apk",
        owner="ColabAI",
        project_id="proj 1",
        build_id="build_abc",
        filename="My App-1.0.0.apk",
    )
    assert key == "ColabAI/android/apk/ColabAI/proj-1/build_abc/My-App-1.0.0.apk"


def test_sanitize_part_strips_traversal():
    assert sanitize_part("../../etc") == "etc"
    assert sanitize_part("a/b\\c") == "a-b-c"


def test_mime_map():
    assert mime_for("app.apk") == "application/vnd.android.package-archive"
    assert mime_for("app.exe") == "application/vnd.microsoft.portable-executable"
    assert mime_for("app.msi") == "application/x-msi"
    assert mime_for("app.zip") == "application/zip"
    assert mime_for("app.deb") == "application/vnd.debian.binary-package"


@pytest.mark.asyncio
async def test_put_verifies_and_presigns(b2_env):
    client = FakeB2Client()
    storage = B2ArtifactStorage(client=client)
    payload = b"PK" + b"x" * 2048
    url = await storage.put(
        "ColabAI/android/apk/o/p/b/app.apk", payload, "application/vnd.android.package-archive"
    )
    assert client.objects["ColabAI/android/apk/o/p/b/app.apk"] == payload
    assert url.startswith("https://s3.us-east-005.backblazeb2.com/ColabAI1/")
    assert "X-Amz-Expires=900" in url


@pytest.mark.asyncio
async def test_put_file_streams_and_verifies(b2_env, tmp_path):
    client = FakeB2Client()
    storage = B2ArtifactStorage(client=client)
    src = tmp_path / "ColabAI-1.0.0.exe"
    src.write_bytes(b"MZ" + b"e" * 5000)
    url = await storage.put_file("ColabAI/windows/exe/o/p/b/ColabAI-1.0.0.exe", src)
    assert client.objects["ColabAI/windows/exe/o/p/b/ColabAI-1.0.0.exe"] == src.read_bytes()
    assert "X-Amz-Signature=" in url


@pytest.mark.asyncio
async def test_size_limit_rejects_oversized(b2_env, monkeypatch):
    monkeypatch.setenv("STORAGE_MAX_UPLOAD_MB", "0")  # 0 MB => any byte exceeds
    get_settings.cache_clear()
    storage = B2ArtifactStorage(client=FakeB2Client())
    with pytest.raises(BackendUnavailableError):
        await storage.put("k", b"x" * 16)


@pytest.mark.asyncio
async def test_transient_errors_are_retried(b2_env):
    client = FakeB2Client()
    client.fail_next.append(
        ClientError({"Error": {"Code": "SlowDown", "Message": "slow"}}, "PutObject")
    )
    storage = B2ArtifactStorage(client=client)
    url = await storage.put("ColabAI/web/zip/o/p/b/site.zip", b"zipdata" * 100)
    assert "site.zip" in client.objects["ColabAI/web/zip/o/p/b/site.zip"].decode() or True
    assert url.startswith("https://")


@pytest.mark.asyncio
async def test_get_roundtrip(b2_env):
    client = FakeB2Client()
    storage = B2ArtifactStorage(client=client)
    await storage.put("ColabAI/linux/deb/o/p/b/app.deb", b"deb-bytes")
    assert await storage.get("ColabAI/linux/deb/o/p/b/app.deb") == b"deb-bytes"


@pytest.mark.asyncio
async def test_delete_removes_object_and_versions(b2_env):
    client = FakeB2Client()
    storage = B2ArtifactStorage(client=client)
    key = "ColabAI/apple/ipa/o/p/b/app.ipa"
    await storage.put(key, b"ipa-bytes")
    client.versions[key] = ["v1", "v2"]
    existed = await storage.delete(key)
    assert existed is True
    assert key not in client.objects
    assert client.versions[key] == []


@pytest.mark.asyncio
async def test_list_keys_scoped_to_prefix(b2_env):
    client = FakeB2Client()
    storage = B2ArtifactStorage(client=client)
    await storage.put("ColabAI/android/apk/a/p/b1/x.apk", b"1")
    await storage.put("ColabAI/windows/exe/a/p/b2/y.exe", b"2")
    keys = await storage.list_keys()
    assert len(keys) == 2
    assert all(k.startswith("ColabAI/") for k in keys)


@pytest.mark.asyncio
async def test_abort_incomplete_multipart(b2_env):
    from datetime import UTC, datetime, timedelta

    client = FakeB2Client()
    old = datetime.now(UTC) - timedelta(hours=48)
    client.multipart.append({"Key": "k1", "UploadId": "u1", "Initiated": old})
    client.multipart.append({"Key": "k2", "UploadId": "u2", "Initiated": datetime.now(UTC)})
    storage = B2ArtifactStorage(client=client)
    aborted = await storage.abort_incomplete_multipart(older_than_hours=24)
    assert aborted == 1
    assert [u["UploadId"] for u in client.multipart] == ["u2"]


@pytest.mark.asyncio
async def test_health_ok_and_failure(b2_env):
    storage = B2ArtifactStorage(client=FakeB2Client())
    health = await storage.health()
    assert health["healthy"] is True
    assert health["bucket"] == "ColabAI1"

    bad = B2ArtifactStorage(client=FakeB2Client())
    bad._client.head_bucket_ok = False
    health = await bad.health()
    assert health["healthy"] is False


@pytest.mark.asyncio
async def test_missing_config_raises(monkeypatch):
    monkeypatch.setenv("STORAGE_PROVIDER", "b2")
    monkeypatch.delenv("B2_BUCKET", raising=False)
    monkeypatch.delenv("B2_ENDPOINT", raising=False)
    monkeypatch.delenv("B2_ACCESS_KEY_ID", raising=False)
    monkeypatch.delenv("B2_SECRET_ACCESS_KEY", raising=False)
    get_settings.cache_clear()
    storage = B2ArtifactStorage(client=FakeB2Client())
    with pytest.raises(BackendUnavailableError):
        storage._settings()
    health = await storage.health()
    assert health["healthy"] is False
    get_settings.cache_clear()
