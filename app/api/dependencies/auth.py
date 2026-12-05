"""FastAPI dependencies: API-key auth for clients and agents."""

from __future__ import annotations

from fastapi import Header

from app.core.security import verify_agent_api_key, verify_api_key


async def require_api_key(x_api_key: str | None = Header(default=None)) -> str:
    return verify_api_key(x_api_key)


async def require_agent_key(x_api_key: str | None = Header(default=None)) -> str:
    return verify_agent_api_key(x_api_key)
