"""Build lifecycle persistence model."""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import JSON, DateTime, Index, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


def _utcnow() -> datetime:
    return datetime.now(UTC)


class BuildRecord(Base):
    __tablename__ = "builds"

    build_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    idempotency_key: Mapped[str | None] = mapped_column(String(128), unique=True, index=True)
    source_request_id: Mapped[str | None] = mapped_column(String(128), index=True)
    project_id: Mapped[str | None] = mapped_column(String(128), index=True)

    name: Mapped[str] = mapped_column(String(80))
    version: Mapped[str] = mapped_column(String(40))
    creator_name: Mapped[str] = mapped_column(String(80))
    source: Mapped[str] = mapped_column(String(64), index=True)
    extension: Mapped[str] = mapped_column(String(8))
    targets: Mapped[list[str]] = mapped_column(JSON, default=list)
    framework: Mapped[str] = mapped_column(String(32))
    build_method: Mapped[str] = mapped_column(String(32))
    priority: Mapped[int] = mapped_column(default=0)
    timeout_seconds: Mapped[int | None] = mapped_column(default=None)

    status: Mapped[str] = mapped_column(String(16), default="queued", index=True)
    command_json: Mapped[dict] = mapped_column(JSON)
    progress: Mapped[dict] = mapped_column(JSON, default=dict)

    backend: Mapped[str | None] = mapped_column(String(32))
    backend_run_id: Mapped[str | None] = mapped_column(String(128))
    error_code: Mapped[str | None] = mapped_column(String(64))
    error_message: Mapped[str | None] = mapped_column(Text)
    retryable: Mapped[bool] = mapped_column(default=False)

    artifact_path: Mapped[str | None] = mapped_column(String(512))
    download_url: Mapped[str | None] = mapped_column(Text)
    sha256: Mapped[str | None] = mapped_column(String(64))
    artifact_size: Mapped[int | None] = mapped_column(default=None)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )

    __table_args__ = (
        Index("ix_builds_status_priority", "status", "priority"),
        Index("ix_builds_source_created", "source", "created_at"),
    )
