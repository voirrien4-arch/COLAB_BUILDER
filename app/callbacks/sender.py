"""Signed callback delivery with retries and replay protection."""

from __future__ import annotations

import asyncio
import json
import logging
import time
from typing import Any

import httpx

from app.core.config import get_settings
from app.core.security import is_safe_external_url, sign_callback_payload

log = logging.getLogger(__name__)


async def deliver_callback(
    callback_url: str,
    payload: dict[str, Any],
    *,
    client: httpx.AsyncClient | None = None,
    max_attempts: int | None = None,
) -> bool:
    """POST a signed JSON callback with exponential backoff retries.

    SSRF-guarded: URL scheme/host validation happens before any request.
    """
    settings = get_settings()
    # Loopback/private callback targets are only reachable in local development;
    # production keeps the strict SSRF block on private addresses.
    allow_private = settings.APP_ENV == "development"
    if not is_safe_external_url(
        callback_url,
        allowed_hosts=settings.allowed_callback_hosts,
        allow_private=allow_private,
    ):
        log.warning("callback URL rejected by SSRF guard", extra={"path": callback_url})
        return False
    max_attempts = max_attempts or settings.CALLBACK_MAX_ATTEMPTS
    body = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode()
    timestamp = int(time.time())
    secret = settings.CALLBACK_SECRET or ""
    signature = sign_callback_payload(body, secret, timestamp) if secret else ""
    headers = {
        "Content-Type": "application/json",
        "X-Builder-Timestamp": str(timestamp),
        "X-Builder-Event": str(payload.get("event", "")),
    }
    if signature:
        headers["X-Builder-Signature"] = f"sha256={signature}"

    own_client = client is None
    http = client or httpx.AsyncClient(timeout=settings.CALLBACK_TIMEOUT_SECONDS)
    try:
        for attempt in range(1, max_attempts + 1):
            try:
                resp = await http.post(callback_url, content=body, headers=headers)
                if 200 <= resp.status_code < 300:
                    return True
                log.warning(
                    "callback non-2xx",
                    extra={"path": callback_url, "attempt": attempt, "status": resp.status_code},
                )
            except httpx.HTTPError as exc:
                log.warning(
                    "callback transport error",
                    extra={"path": callback_url, "attempt": attempt, "error": str(exc)[:200]},
                )
            if attempt < max_attempts:
                await asyncio.sleep(min(2 ** (attempt - 1), 30))
        return False
    finally:
        if own_client:
            await http.aclose()
