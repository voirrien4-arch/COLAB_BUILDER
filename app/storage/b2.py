"""Backblaze B2 artifact storage (S3-compatible) via boto3.

Design rules:
- The bucket stays private; downloads only through short-lived presigned URLs
  generated server-side. Credentials never leave the server environment.
- Keys are organized as <prefix>/<platform>/<format>/<owner>/<project>/<build>/<file>.
- Uploads stream from disk (never whole-file in memory for large artifacts),
  use managed multipart transfer with concurrency limits, verify the object
  with head_object after upload, and retry transient failures with backoff.
"""

from __future__ import annotations

import asyncio
import io
import logging
import mimetypes
import re
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import boto3
from boto3.s3.transfer import TransferConfig
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from app.core.config import get_settings
from app.core.exceptions import BackendUnavailableError
from app.storage.base import ArtifactStorage

log = logging.getLogger(__name__)

_MIME_OVERRIDES = {
    "apk": "application/vnd.android.package-archive",
    "aab": "application/octet-stream",
    "ipa": "application/octet-stream",
    "exe": "application/vnd.microsoft.portable-executable",
    "msi": "application/x-msi",
    "msix": "application/vnd.msix",
    "dmg": "application/x-apple-diskimage",
    "pkg": "application/x-newtonsoft-pkg",
    "deb": "application/vnd.debian.binary-package",
    "rpm": "application/x-rpm",
    "appimage": "application/x-executable",
    "zip": "application/zip",
    "tar": "application/x-tar",
    "gz": "application/gzip",
}

_SAFE_PART = re.compile(r"[^A-Za-z0-9_.-]+")


def sanitize_part(value: str, fallback: str = "unknown") -> str:
    cleaned = _SAFE_PART.sub("-", value).strip("-.")
    return cleaned[:80] or fallback


def mime_for(filename: str) -> str:
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext in _MIME_OVERRIDES:
        return _MIME_OVERRIDES[ext]
    guessed, _ = mimetypes.guess_type(filename)
    return guessed or "application/octet-stream"


def build_key(
    *,
    platform: str,
    fmt: str,
    owner: str,
    project_id: str | None,
    build_id: str,
    filename: str,
) -> str:
    prefix = sanitize_part(get_settings().STORAGE_PREFIX, "ColabAI")
    parts = [
        prefix,
        sanitize_part(platform or "other", "other"),
        sanitize_part(fmt or "other", "other"),
        sanitize_part(owner or "anonymous", "anonymous"),
        sanitize_part(project_id or "no-project", "no-project"),
        sanitize_part(build_id, "no-build"),
        sanitize_part(filename, "artifact.bin"),
    ]
    return "/".join(parts)


class B2ArtifactStorage(ArtifactStorage):
    name = "b2"

    def __init__(self, client: Any | None = None) -> None:
        # client is injectable for tests; production lazily builds a boto3 client.
        self._client = client

    def _settings(self):
        s = get_settings()
        if not (s.B2_BUCKET and s.B2_ENDPOINT and s.B2_ACCESS_KEY_ID and s.B2_SECRET_ACCESS_KEY):
            raise BackendUnavailableError(
                "B2 storage is not configured (B2_BUCKET/B2_ENDPOINT/B2_ACCESS_KEY_ID/"
                "B2_SECRET_ACCESS_KEY missing)"
            )
        return s

    def _boto_client(self) -> Any:
        if self._client is not None:
            return self._client
        s = self._settings()
        self._client = boto3.client(
            "s3",
            endpoint_url=s.B2_ENDPOINT,
            region_name=s.B2_REGION,
            aws_access_key_id=s.B2_ACCESS_KEY_ID,
            aws_secret_access_key=s.B2_SECRET_ACCESS_KEY,
            config=Config(
                signature_version="s3v4",
                retries={"max_attempts": s.STORAGE_RETRY_ATTEMPTS, "mode": "adaptive"},
                max_pool_connections=max(10, s.STORAGE_MAX_CONCURRENT_UPLOADS * 2),
            ),
        )
        return self._client

    def _transfer_config(self) -> TransferConfig:
        s = get_settings()
        return TransferConfig(
            multipart_threshold=s.STORAGE_MULTIPART_THRESHOLD_MB * 1024 * 1024,
            max_concurrency=s.STORAGE_MAX_CONCURRENT_UPLOADS,
            multipart_chunksize=64 * 1024 * 1024,
            use_threads=True,
        )

    async def _retry(self, op, *args, **kwargs):
        s = get_settings()
        last: Exception | None = None
        for attempt in range(1, s.STORAGE_RETRY_ATTEMPTS + 1):
            try:
                return await asyncio.to_thread(op, *args, **kwargs)
            except (ClientError, BotoCoreError, OSError) as exc:
                last = exc
                code = getattr(exc, "response", {}).get("Error", {}).get("Code", "")
                transient = code in {
                    "RequestTimeout",
                    "ServiceUnavailable",
                    "InternalError",
                    "SlowDown",
                    "ConnectionError",
                    "PriorRequestNotComplete",
                } or isinstance(exc, (BotoCoreError, OSError))
                if not transient or attempt == s.STORAGE_RETRY_ATTEMPTS:
                    raise BackendUnavailableError(f"B2 operation failed: {exc}") from exc
                delay = min(0.5 * (2 ** (attempt - 1)), 10.0)
                log.warning(
                    "b2 transient failure, retrying",
                    extra={"attempt": attempt, "error": str(exc)},
                )
                await asyncio.sleep(delay)
        raise BackendUnavailableError(f"B2 operation failed after retries: {last}")

    def _check_size(self, size: int) -> None:
        s = get_settings()
        limit = s.STORAGE_MAX_UPLOAD_MB * 1024 * 1024
        if size > limit:
            raise BackendUnavailableError(
                f"Artifact size {size} exceeds STORAGE_MAX_UPLOAD_MB={s.STORAGE_MAX_UPLOAD_MB}"
            )

    async def put(
        self, key: str, data: bytes, content_type: str = "application/octet-stream"
    ) -> str:
        self._check_size(len(data))
        client = self._boto_client()
        bucket = self._settings().B2_BUCKET
        await self._retry(
            lambda: client.upload_fileobj(
                io.BytesIO(data),  # fresh stream per attempt: s3transfer may close it
                bucket,
                key,
                ExtraArgs={"ContentType": content_type},
                Config=self._transfer_config(),
            )
        )
        await self._verify(key, len(data))
        return self.presigned_get(key)

    async def put_file(self, key: str, path: str | Path, content_type: str | None = None) -> str:
        p = Path(path)
        size = p.stat().st_size
        self._check_size(size)
        client = self._boto_client()
        bucket = self._settings().B2_BUCKET
        ctype = content_type or mime_for(p.name)
        await self._retry(
            lambda: client.upload_file(
                str(p),
                bucket,
                key,
                ExtraArgs={"ContentType": ctype},
                Config=self._transfer_config(),
            )
        )
        await self._verify(key, size)
        return self.presigned_get(key)

    async def _verify(self, key: str, expected_size: int) -> None:
        client = self._boto_client()
        bucket = self._settings().B2_BUCKET
        head = await self._retry(client.head_object, Bucket=bucket, Key=key)
        actual = int(head["ContentLength"])
        if actual != expected_size:
            raise BackendUnavailableError(
                f"B2 verification failed for {key}: size {actual} != {expected_size}"
            )

    def presigned_get(self, key: str, expires: int | None = None) -> str:
        s = self._settings()
        ttl = expires or s.STORAGE_URL_TTL_SECONDS
        client = self._boto_client()
        return client.generate_presigned_url(
            "get_object",
            Params={"Bucket": s.B2_BUCKET, "Key": key},
            ExpiresIn=ttl,
        )

    def presigned_get_expiry(self, expires: int | None = None) -> str:
        s = get_settings()
        ttl = expires or s.STORAGE_URL_TTL_SECONDS
        return datetime.fromtimestamp(time.time() + ttl, tz=UTC).isoformat()

    async def get(self, key: str) -> bytes:
        client = self._boto_client()
        bucket = self._settings().B2_BUCKET
        try:
            resp = await self._retry(client.get_object, Bucket=bucket, Key=key)
        except BackendUnavailableError as exc:
            raise BackendUnavailableError(f"B2 GET failed for {key}: {exc}") from exc
        body = resp["Body"]
        try:
            return await asyncio.to_thread(body.read)
        finally:
            body.close()

    async def head(self, key: str) -> dict[str, Any]:
        client = self._boto_client()
        bucket = self._settings().B2_BUCKET
        head = await self._retry(client.head_object, Bucket=bucket, Key=key)
        return {
            "size": int(head["ContentLength"]),
            "etag": head.get("ETag", "").strip('"'),
            "content_type": head.get("ContentType", ""),
            "last_modified": head.get("LastModified").isoformat()
            if head.get("LastModified")
            else None,
        }

    async def delete(self, key: str) -> bool:
        """Delete the object in B2 (all versions) and report whether it existed."""
        client = self._boto_client()
        bucket = self._settings().B2_BUCKET
        existed = True
        try:
            await self._retry(client.head_object, Bucket=bucket, Key=key)
        except BackendUnavailableError:
            existed = False
        await self._retry(client.delete_object, Bucket=bucket, Key=key)
        try:
            versions = await self._retry(client.list_object_versions, Bucket=bucket, Prefix=key)
        except BackendUnavailableError:
            versions = {}
        for version in versions.get("Versions", []):
            if version["Key"] == key:
                await self._retry(
                    client.delete_object,
                    Bucket=bucket,
                    Key=key,
                    VersionId=version["VersionId"],
                )
        return existed

    async def list_keys(self, prefix: str = "") -> list[str]:
        client = self._boto_client()
        bucket = self._settings().B2_BUCKET
        full_prefix = f"{get_settings().STORAGE_PREFIX}/"
        if prefix:
            full_prefix = f"{full_prefix}{prefix}"
        keys: list[str] = []
        token: str | None = None
        while True:
            kwargs: dict[str, Any] = {"Bucket": bucket, "Prefix": full_prefix}
            if token:
                kwargs["ContinuationToken"] = token
            page = await self._retry(client.list_objects_v2, **kwargs)
            keys.extend(obj["Key"] for obj in page.get("Contents", []))
            if not page.get("IsTruncated"):
                break
            token = page.get("NextContinuationToken")
        return keys

    async def abort_incomplete_multipart(self, older_than_hours: int = 24) -> int:
        """Abort multipart uploads abandoned on the bucket."""
        client = self._boto_client()
        bucket = self._settings().B2_BUCKET
        aborted = 0
        uploads = await self._retry(client.list_multipart_uploads, Bucket=bucket)
        for upload in uploads.get("Uploads", []):
            initiated = upload.get("Initiated")
            if initiated is None:
                continue
            age_hours = (datetime.now(UTC) - initiated).total_seconds() / 3600
            if age_hours >= older_than_hours:
                await self._retry(
                    client.abort_multipart_upload,
                    Bucket=bucket,
                    Key=upload["Key"],
                    UploadId=upload["UploadId"],
                )
                aborted += 1
        return aborted

    async def health(self) -> dict[str, bool | str]:
        try:
            s = self._settings()
            client = self._boto_client()
            await asyncio.to_thread(client.head_bucket, Bucket=s.B2_BUCKET)
            return {
                "healthy": True,
                "provider": self.name,
                "bucket": s.B2_BUCKET,
                "region": s.B2_REGION,
                "endpoint": s.B2_ENDPOINT,
            }
        except (BackendUnavailableError, BotoCoreError, ClientError) as exc:
            return {"healthy": False, "provider": self.name, "reason": str(exc)}
