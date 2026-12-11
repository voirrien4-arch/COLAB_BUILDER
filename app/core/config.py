"""Centralized, environment-driven configuration with startup validation."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[2]

VALID_EXTENSIONS = {
    "apk",
    "aab",
    "exe",
    "msi",
    "msix",
    "dll",
    "ipa",
    "dmg",
    "pkg",
    "deb",
    "rpm",
    "appimage",
    "app",
    "web",
    "zip",
    "tar",
    "gz",
}
VALID_TARGETS = {"android", "windows", "ios", "web", "linux", "macos", "archive"}
TARGET_FOR_EXTENSION = {
    "apk": "android",
    "aab": "android",
    "exe": "windows",
    "msi": "windows",
    "msix": "windows",
    "dll": "windows",
    "ipa": "ios",
    "dmg": "macos",
    "pkg": "macos",
    "deb": "linux",
    "rpm": "linux",
    "appimage": "linux",
    "app": "macos",
    "web": "web",
    "zip": "web",
    "tar": "archive",
    "gz": "archive",
}


class Settings(BaseSettings):
    """All runtime configuration, loaded from environment variables / .env."""

    model_config = SettingsConfigDict(
        env_file=os.environ.get("ENV_FILE", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Core
    APP_ENV: str = "development"
    APP_NAME: str = "colab_digitalLAB_GN_builder"
    API_PREFIX: str = "/api/v1"
    API_KEYS: str = "dev-only-key-change-me"
    AGENT_API_KEYS: str = ""

    # Database / queue
    DATABASE_URL: str = "sqlite+aiosqlite:///./builder.db"
    REDIS_URL: str = ""
    QUEUE_BACKEND: str = "asyncio"  # asyncio | rq
    MAX_CONCURRENT_BUILDS: int = 3
    BUILD_TIMEOUT_SECONDS: int = 3600

    # GitHub Actions backend
    GITHUB_TOKEN: str = ""
    GITHUB_OWNER: str = ""
    GITHUB_REPOSITORY: str = ""
    GITHUB_WORKFLOW_ANDROID: str = "build-android.yml"
    GITHUB_WORKFLOW_WINDOWS: str = "build-windows.yml"
    GITHUB_WORKFLOW_WINDOWS_ELECTRON: str = "build-windows-electron.yml"
    GITHUB_WORKFLOW_IOS: str = "build-ios.yml"
    GITHUB_WORKFLOW_WEB: str = "build-web.yml"
    GITHUB_WORKFLOW_LINUX: str = "build-linux.yml"
    GITHUB_WORKFLOW_MACOS: str = "build-macos.yml"
    GITHUB_API_BASE: str = "https://api.github.com"

    # Memory
    MEMORY_PROVIDER: str = "disabled"  # disabled | mem0_api | mem0_self_hosted
    MEM0_API_KEY: str = ""
    MEM0_BASE_URL: str = "https://api.mem0.ai"

    # Storage
    STORAGE_PROVIDER: str = "local"  # local | s3 | b2
    STORAGE_DIR: str = "./artifacts"
    STORAGE_BUCKET: str = ""
    STORAGE_ENDPOINT: str = ""
    STORAGE_REGION: str = "us-east-1"
    STORAGE_ACCESS_KEY: str = ""
    STORAGE_SECRET_KEY: str = ""
    # Backblaze B2 (S3-compatible). Secrets must only ever live in server env.
    B2_ENDPOINT: str = ""
    B2_REGION: str = "us-east-005"
    B2_BUCKET: str = ""
    B2_ACCESS_KEY_ID: str = ""
    B2_SECRET_ACCESS_KEY: str = ""
    STORAGE_PREFIX: str = "ColabAI"
    STORAGE_URL_TTL_SECONDS: int = 3600
    STORAGE_MAX_UPLOAD_MB: int = 2048
    STORAGE_MULTIPART_THRESHOLD_MB: int = 64
    STORAGE_MAX_CONCURRENT_UPLOADS: int = 4
    STORAGE_RETRY_ATTEMPTS: int = 5
    DOWNLOAD_URL_BASE: str = "http://localhost:8000"
    ARTIFACT_URL_TTL_SECONDS: int = 86400

    # Security: optional API-key -> owner mapping ("key1=alice,key2=bob").
    # When set, artifact management endpoints enforce per-owner isolation.
    API_KEY_OWNERS: str = ""

    # Callbacks
    CALLBACK_SECRET: str = ""
    CALLBACK_MAX_ATTEMPTS: int = 5
    CALLBACK_TIMEOUT_SECONDS: int = 10

    # Security
    MAX_REQUEST_BYTES: int = 65536
    RATE_LIMIT_PER_MINUTE: int = 60
    ALLOWED_CALLBACK_HOSTS: str = ""
    ALLOWED_ICON_HOSTS: str = ""

    @field_validator("QUEUE_BACKEND")
    @classmethod
    def _validate_queue_backend(cls, v: str) -> str:
        if v not in {"asyncio", "rq"}:
            raise ValueError("QUEUE_BACKEND must be 'asyncio' or 'rq'")
        return v

    @field_validator("MEMORY_PROVIDER")
    @classmethod
    def _validate_memory_provider(cls, v: str) -> str:
        if v not in {"disabled", "mem0_api", "mem0_self_hosted"}:
            raise ValueError("MEMORY_PROVIDER must be disabled | mem0_api | mem0_self_hosted")
        return v

    @field_validator("STORAGE_PROVIDER")
    @classmethod
    def _validate_storage_provider(cls, v: str) -> str:
        if v not in {"local", "s3", "b2"}:
            raise ValueError("STORAGE_PROVIDER must be 'local', 's3' or 'b2'")
        return v

    @property
    def api_keys(self) -> set[str]:
        return {k.strip() for k in self.API_KEYS.split(",") if k.strip()}

    @property
    def agent_api_keys(self) -> set[str]:
        return {k.strip() for k in self.AGENT_API_KEYS.split(",") if k.strip()}

    @property
    def allowed_callback_hosts(self) -> set[str] | None:
        hosts = {h.strip().lower() for h in self.ALLOWED_CALLBACK_HOSTS.split(",") if h.strip()}
        return hosts or None

    @property
    def allowed_icon_hosts(self) -> set[str] | None:
        hosts = {h.strip().lower() for h in self.ALLOWED_ICON_HOSTS.split(",") if h.strip()}
        return hosts or None

    @property
    def api_key_owners(self) -> dict[str, str] | None:
        """Map API key -> owner when API_KEY_OWNERS is configured, else None."""
        mapping: dict[str, str] = {}
        for pair in self.API_KEY_OWNERS.split(","):
            pair = pair.strip()
            if not pair or "=" not in pair:
                continue
            key, owner = pair.split("=", 1)
            if key.strip() and owner.strip():
                mapping[key.strip()] = owner.strip()
        return mapping or None

    def validate_startup(self) -> list[str]:
        """Return a list of configuration problems that block startup."""
        problems: list[str] = []
        if self.APP_ENV == "production":
            if "dev-only-key-change-me" in self.api_keys:
                problems.append(
                    "API_KEYS still contains the development placeholder in production."
                )
            if not self.CALLBACK_SECRET:
                problems.append("CALLBACK_SECRET is required in production for signed callbacks.")
            if self.STORAGE_PROVIDER == "local":
                problems.append("STORAGE_PROVIDER=local is not recommended in production.")
        if self.QUEUE_BACKEND == "rq" and not self.REDIS_URL:
            problems.append("QUEUE_BACKEND=rq requires REDIS_URL.")
        if self.STORAGE_PROVIDER == "s3" and not (
            self.STORAGE_BUCKET and self.STORAGE_ENDPOINT and self.STORAGE_ACCESS_KEY
        ):
            problems.append("STORAGE_PROVIDER=s3 requires bucket, endpoint and access key.")
        if self.STORAGE_PROVIDER == "b2" and not (
            self.B2_BUCKET
            and self.B2_ENDPOINT
            and self.B2_ACCESS_KEY_ID
            and self.B2_SECRET_ACCESS_KEY
        ):
            problems.append(
                "STORAGE_PROVIDER=b2 requires B2_BUCKET, B2_ENDPOINT, "
                "B2_ACCESS_KEY_ID and B2_SECRET_ACCESS_KEY."
            )
        if self.MEMORY_PROVIDER in {"mem0_api", "mem0_self_hosted"} and not self.MEM0_API_KEY:
            problems.append(f"MEMORY_PROVIDER={self.MEMORY_PROVIDER} requires MEM0_API_KEY.")
        return problems


@lru_cache
def get_settings() -> Settings:
    return Settings()
