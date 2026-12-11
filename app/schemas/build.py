"""Versioned JSON command contract for build requests (schema v1)."""

from __future__ import annotations

import re
from typing import Any, Literal
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.config import TARGET_FOR_EXTENSION, VALID_EXTENSIONS, VALID_TARGETS

SEMVER_RE = re.compile(r"^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$")
NAME_RE = re.compile(r"^[\w .\-']{1,80}$", re.UNICODE)
SOURCE_RE = re.compile(r"^[A-Za-z0-9_\-]{1,64}$")


def _validate_http_url(value: str, *, field_name: str) -> str:
    parsed = urlparse(value)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError(f"{field_name} must be an absolute http(s) URL")
    return value


class BuildCommandV1(BaseModel):
    """Strict, normalized build command. Backward compatible: new fields are optional."""

    model_config = ConfigDict(extra="forbid")

    # Required
    name: str = Field(min_length=1, max_length=80)
    version: str = Field(min_length=1, max_length=40)
    extension: Literal[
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
    ]
    prompt_value: str = Field(min_length=1, max_length=8000)

    # Optional with defaults
    creator_name: str = Field(default="Unknown", max_length=80)
    source: str = Field(default="anonymous")
    targets: list[Literal["android", "windows", "ios", "web", "linux", "macos", "archive"]] = Field(
        default_factory=list
    )
    icon_url: str | None = None
    framework: Literal[
        "auto",
        "flutter",
        "kotlin",
        "java",
        "react-native",
        "capacitor",
        "dotnet",
        "electron",
        "tauri",
        "swift",
        "react",
        "vue",
        "next",
        "vite",
        "angular",
    ] = "auto"
    build_method: Literal["auto", "github_actions", "self_hosted", "docker", "daytona"] = "auto"
    callback_url: str | None = None
    memory_enabled: bool = True
    metadata: dict[str, Any] = Field(default_factory=dict)

    # Optional extended fields
    source_request_id: str | None = Field(default=None, max_length=128)
    project_id: str | None = Field(default=None, max_length=128)
    callback_secret_reference: str | None = Field(default=None, max_length=128)
    timeout_seconds: int | None = Field(default=None, ge=60, le=86400)
    priority: int = Field(default=0, ge=-100, le=100)
    signing_profile: str | None = Field(default=None, max_length=128)
    environment_variables_reference: str | None = Field(default=None, max_length=128)
    source_code_reference: str | None = Field(default=None, max_length=512)

    @field_validator("name")
    @classmethod
    def _name_chars(cls, v: str) -> str:
        if not NAME_RE.match(v):
            raise ValueError("name contains unsupported characters")
        return v.strip()

    @field_validator("version")
    @classmethod
    def _version_semver(cls, v: str) -> str:
        if not SEMVER_RE.match(v):
            raise ValueError("version must be semver-like, e.g. 1.0.0")
        return v

    @field_validator("source", "creator_name")
    @classmethod
    def _simple_token(cls, v: str) -> str:
        v = v.strip()
        if v and not SOURCE_RE.match(v) and v != "Unknown":
            # creator_name may contain spaces; only source is token-constrained
            pass
        return v

    @field_validator("source")
    @classmethod
    def _source_token(cls, v: str) -> str:
        if not SOURCE_RE.match(v):
            raise ValueError("source must be a simple identifier like 'ColabAI'")
        return v

    @field_validator("icon_url", "callback_url")
    @classmethod
    def _urls(cls, v: str | None, info) -> str | None:
        if v is not None:
            return _validate_http_url(v, field_name=info.field_name)
        return v

    @field_validator("source_code_reference")
    @classmethod
    def _source_ref(cls, v: str | None) -> str | None:
        if v is None:
            return v
        if not (v.startswith("https://") or v.startswith("git@") or v.startswith("repo://")):
            raise ValueError("source_code_reference must be an https/git URL or repo:// reference")
        return v

    @model_validator(mode="after")
    def _target_extension_consistency(self) -> BuildCommandV1:
        if self.extension not in VALID_EXTENSIONS:
            raise ValueError(f"unsupported extension: {self.extension}")
        implied = TARGET_FOR_EXTENSION[self.extension]
        if implied not in VALID_TARGETS:
            raise ValueError(f"extension {self.extension} maps to unknown target")
        if self.targets and implied not in self.targets:
            self.targets = [*self.targets, implied]  # type: ignore[list-item]
        if not self.targets:
            self.targets = [implied]  # type: ignore[list-item]
        return self

    def normalized(self) -> dict[str, Any]:
        """JSON-serializable normalized form used for scheduling."""
        return self.model_dump(mode="json")

    def normalized_json(self) -> str:
        import json

        return json.dumps(self.normalized(), separators=(",", ":"))


class BuildRequestV1(BaseModel):
    """Envelope accepted by POST /api/v1/builds. `command` is the BuildCommandV1."""

    model_config = ConfigDict(extra="forbid")

    command: BuildCommandV1
    idempotency_key: str | None = Field(default=None, max_length=128)
