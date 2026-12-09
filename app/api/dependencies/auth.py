"""FastAPI dependencies: API-key auth for clients and agents."""

from __future__ import annotations

from fastapi import Header

from app.core.security import owner_for_api_key, verify_agent_api_key, verify_api_key


async def require_api_key(x_api_key: str | None = Header(default=None)) -> str:
    return verify_api_key(x_api_key)


async def require_api_key_owner(
    x_api_key: str | None = Header(default=None),
) -> tuple[str, str | None]:
    """Validated API key plus its owner (None in single-tenant mode)."""
    key = verify_api_key(x_api_key)
    return key, owner_for_api_key(key)


async def require_agent_key(x_api_key: str | None = Header(default=None)) -> str:
    return verify_agent_api_key(x_api_key)
