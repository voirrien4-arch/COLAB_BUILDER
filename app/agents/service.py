"""Agent Integration Layer: scoped, audited access for external AI agents.

Agents authenticate with a dedicated AGENT_API_KEY, may only act on projects they
are scoped to, and every action is written to the audit log. Agents never receive
secrets, signing material, other users' projects or host filesystem access.
"""

from __future__ import annotations

import json
import logging
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import AuthorizationError
from app.schemas.build import BuildCommandV1
from app.services import build_service

log = logging.getLogger(__name__)

# Capabilities an agent key may hold; anything outside this set is refused.
AGENT_CAPABILITIES = {
    "builds:submit",
    "builds:read",
    "builds:cancel",
    "builds:logs",
    "memory:read",
    "memory:write",
    "projects:read",
}


class AgentService:
    def __init__(
        self,
        allowed_projects: set[str] | None = None,
        capabilities: set[str] | None = None,
        audit_path: str | None = None,
    ) -> None:
        self._allowed_projects = allowed_projects  # None = all projects (dev only)
        self._capabilities = capabilities or set(AGENT_CAPABILITIES)
        self._audit_path = Path(audit_path) if audit_path else Path("reports/audit.log")

    def _audit(self, action: str, details: dict[str, Any]) -> None:
        self._audit_path.parent.mkdir(parents=True, exist_ok=True)
        entry = {
            "ts": datetime.now(UTC).isoformat(),
            "action": action,
            **details,
        }
        with self._audit_path.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(entry, ensure_ascii=False, default=str) + "\n")
        log.info("agent action", extra={"action": action})

    def _require(self, capability: str, project_id: str | None) -> None:
        if capability not in self._capabilities:
            raise AuthorizationError(f"Agent lacks capability '{capability}'")
        if self._allowed_projects is not None and project_id not in self._allowed_projects:
            raise AuthorizationError(f"Agent is not scoped to project '{project_id}'")

    async def submit_build(
        self,
        session: AsyncSession,
        command: BuildCommandV1,
        idempotency_key: str | None,
        actor: str = "agent",
    ) -> tuple[str, bool]:
        self._require("builds:submit", command.project_id)
        record, replayed = await build_service.create_build(session, command, idempotency_key)
        self._audit(
            "builds:submit",
            {
                "actor": actor,
                "build_id": record.build_id,
                "project_id": command.project_id,
                "replayed": replayed,
            },
        )
        return record.build_id, replayed

    async def get_build(self, session: AsyncSession, build_id: str, actor: str = "agent") -> Any:
        self._require("builds:read", None)
        record = await build_service.get_build(session, build_id)
        if self._allowed_projects is not None and record.project_id not in self._allowed_projects:
            raise AuthorizationError("Agent is not scoped to this build's project")
        self._audit("builds:read", {"actor": actor, "build_id": build_id})
        return record

    async def cancel_build(self, session: AsyncSession, build_id: str, actor: str = "agent") -> Any:
        self._require("builds:cancel", None)
        record = await build_service.get_build(session, build_id)
        if self._allowed_projects is not None and record.project_id not in self._allowed_projects:
            raise AuthorizationError("Agent is not scoped to this build's project")
        record = await build_service.cancel_build(session, record)
        self._audit("builds:cancel", {"actor": actor, "build_id": build_id})
        return record

    async def explain_failure(
        self, session: AsyncSession, build_id: str, actor: str = "agent"
    ) -> dict[str, Any]:
        from app.orchestrator.errors import SIGNATURES

        record = await self.get_build(session, build_id, actor=actor)
        message = record.error_message or ""
        matched = next(
            (
                s
                for s in SIGNATURES
                if any(
                    __import__("re").search(p, message, __import__("re").IGNORECASE)
                    for p in s.patterns
                )
            ),
            None,
        )
        explanation = {
            "build_id": build_id,
            "error_code": record.error_code,
            "message": message,
            "retryable": record.retryable,
            "known_signature": matched.code if matched else None,
            "suggestions": list(matched.suggestions)
            if matched
            else ["No known signature matched; inspect the full logs."],
        }
        self._audit("builds:explain", {"actor": actor, "build_id": build_id})
        return explanation


def agent_service_from_env() -> AgentService:
    settings = get_settings()
    # AGENT_PROJECT_SCOPE optionally restricts agent keys to a CSV of project ids.
    scope = getattr(settings, "AGENT_PROJECT_SCOPE", "")
    projects = {p.strip() for p in scope.split(",") if p.strip()} or None
    return AgentService(allowed_projects=projects)
