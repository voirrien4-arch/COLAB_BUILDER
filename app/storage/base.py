"""Artifact storage abstraction: local disk or S3-compatible object storage."""

from __future__ import annotations

import hashlib
import hmac
from abc import ABC, abstractmethod
from datetime import UTC
from pathlib import Path
from urllib.parse import quote

from app.core.config import get_settings
from app.core.exceptions import BackendUnavailableError


def sha256_of(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class ArtifactStorage(ABC):
    name: str = "abstract"

    @abstractmethod
    async def put(
        self, key: str, data: bytes, content_type: str = "application/octet-stream"
    ) -> str:
        """Store bytes under key; returns a stable (signed) download URL."""

    @abstractmethod
    async def get(self, key: str) -> bytes:
        pass

    @abstractmethod
    async def health(self) -> dict[str, bool | str]:
        pass


class LocalArtifactStorage(ArtifactStorage):
    name = "local"

    def _dir(self) -> Path:
        settings = get_settings()
        base = Path(settings.STORAGE_DIR).resolve()
        base.mkdir(parents=True, exist_ok=True)
        return base

    def _url(self, key: str) -> str:
        settings = get_settings()
        base = settings.DOWNLOAD_URL_BASE.rstrip("/")
        return f"{base}/api/v1/artifacts/{quote(key, safe='/')}"

    async def put(
        self, key: str, data: bytes, content_type: str = "application/octet-stream"
    ) -> str:
        # key must stay inside the storage dir (path traversal protection)
        base = self._dir()
        target = (base / key).resolve()
        if base not in target.parents and target != base:
            raise BackendUnavailableError("Invalid artifact key")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        return self._url(key)

    async def get(self, key: str) -> bytes:
        base = self._dir()
        target = (base / key).resolve()
        if base not in target.parents and target != base:
            raise BackendUnavailableError("Invalid artifact key")
        return target.read_bytes()

    async def health(self) -> dict[str, bool | str]:
        try:
            self._dir()
            return {"healthy": True, "provider": self.name}
        except OSError as exc:
            return {"healthy": False, "provider": self.name, "reason": str(exc)}


class S3ArtifactStorage(ArtifactStorage):
    """S3-compatible storage with SigV4 presigned download URLs.

    Uses only stdlib signing to avoid extra dependencies; PUT via presigned URL too.
    """

    name = "s3"

    def _config(self):
        s = get_settings()
        if not (
            s.STORAGE_BUCKET
            and s.STORAGE_ENDPOINT
            and s.STORAGE_ACCESS_KEY
            and s.STORAGE_SECRET_KEY
        ):
            raise BackendUnavailableError("S3 storage is not fully configured")
        return s

    def _presign(self, method: str, key: str, expires: int) -> str:
        s = self._config()
        from datetime import datetime

        now = datetime.now(UTC)
        amz_date = now.strftime("%Y%m%dT%H%M%SZ")
        date_stamp = now.strftime("%Y%m%d")
        region = "us-east-1"
        service = "s3"
        host = s.STORAGE_ENDPOINT.split("://", 1)[-1].rstrip("/")
        scope = f"{date_stamp}/{region}/{service}/aws4_request"
        params = {
            "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
            "X-Amz-Credential": f"{s.STORAGE_ACCESS_KEY}/{scope}",
            "X-Amz-Date": amz_date,
            "X-Amz-Expires": str(expires),
            "X-Amz-SignedHeaders": "host",
        }
        canonical_qs = "&".join(
            f"{quote(k, safe='')}={quote(v, safe='')}" for k, v in sorted(params.items())
        )
        resource = f"/{s.STORAGE_BUCKET}/{quote(key, safe='/')}"
        canonical_request = (
            f"{method}\n{resource}\n{canonical_qs}\nhost:{host}\n\nhost\nUNSIGNED-PAYLOAD"
        )
        digest = hashlib.sha256(canonical_request.encode()).hexdigest()
        string_to_sign = f"AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{digest}"

        def _hmac(key: bytes, msg: str) -> bytes:
            return hmac.new(key, msg.encode(), hashlib.sha256).digest()

        k_date = _hmac(f"AWS4{s.STORAGE_SECRET_KEY}".encode(), date_stamp)
        k_region = _hmac(k_date, region)
        k_service = _hmac(k_region, service)
        k_signing = _hmac(k_service, "aws4_request")
        signature = hmac.new(k_signing, string_to_sign.encode(), hashlib.sha256).hexdigest()
        return (
            f"https://{host}/{s.STORAGE_BUCKET}/{quote(key, safe='/')}"
            f"?{canonical_qs}&X-Amz-Signature={signature}"
        )

    async def put(
        self, key: str, data: bytes, content_type: str = "application/octet-stream"
    ) -> str:
        import httpx

        s = self._config()
        put_url = self._presign("PUT", key, 3600)
        async with httpx.AsyncClient(timeout=120.0) as client:
            resp = await client.put(put_url, content=data, headers={"Content-Type": content_type})
        if resp.status_code not in (200, 201):
            raise BackendUnavailableError(f"S3 PUT failed: HTTP {resp.status_code}")
        return self._presign("GET", key, s.ARTIFACT_URL_TTL_SECONDS)

    async def get(self, key: str) -> bytes:
        import httpx

        get_url = self._presign("GET", key, 3600)
        async with httpx.AsyncClient(timeout=120.0) as client:
            resp = await client.get(get_url)
        if resp.status_code != 200:
            raise BackendUnavailableError(f"S3 GET failed: HTTP {resp.status_code}")
        return resp.content

    async def health(self) -> dict[str, bool | str]:
        try:
            self._config()
            return {"healthy": True, "provider": self.name}
        except BackendUnavailableError as exc:
            return {"healthy": False, "provider": self.name, "reason": str(exc)}


def get_storage() -> ArtifactStorage:
    settings = get_settings()
    if settings.STORAGE_PROVIDER == "s3":
        return S3ArtifactStorage()
    if settings.STORAGE_PROVIDER == "b2":
        from app.storage.b2 import B2ArtifactStorage

        return B2ArtifactStorage()
    return LocalArtifactStorage()
