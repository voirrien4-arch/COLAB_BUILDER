"""Artifact metadata persistence model (stored objects in B2/S3/local)."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.models.build import Base, _utcnow


class ArtifactRecord(Base):
    __tablename__ = "artifacts"

    artifact_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    owner: Mapped[str] = mapped_column(String(128), index=True)
    project_id: Mapped[str | None] = mapped_column(String(128), index=True)
    build_id: Mapped[str] = mapped_column(String(64), index=True)

    file_name: Mapped[str] = mapped_column(String(255))
    extension: Mapped[str] = mapped_column(String(16))
    mime_type: Mapped[str] = mapped_column(String(128))
    platform: Mapped[str] = mapped_column(String(32), default="other")
    format: Mapped[str] = mapped_column(String(32), default="other")
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)

    storage_provider: Mapped[str] = mapped_column(String(16))
    storage_key: Mapped[str] = mapped_column(String(1024))
    sha256: Mapped[str] = mapped_column(String(64), index=True)

    transfer_status: Mapped[str] = mapped_column(String(16), default="pending", index=True)
    available: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    version: Mapped[str] = mapped_column(String(40), default="")

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)

    __table_args__ = (
        Index("ix_artifacts_owner_created", "owner", "created_at"),
        Index("ix_artifacts_build", "build_id"),
        Index("ix_artifacts_project", "project_id", "available"),
    )
