"""API-key auth, SSRF-safe URL checks, HMAC callback signing, path safety."""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import secrets
from urllib.parse import urlparse

from app.core.config import Settings, get_settings
from app.core.exceptions import AuthenticationError


def constant_time_compare(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode(), b.encode())


def verify_api_key(provided: str | None, settings: Settings | None = None) -> str:
    """Validate an X-API-Key value; returns the key on success."""
    settings = settings or get_settings()
    if not provided or provided not in settings.api_keys:
        raise AuthenticationError("Invalid or missing API key")
    return provided


def verify_agent_api_key(provided: str | None, settings: Settings | None = None) -> str:
    settings = settings or get_settings()
    if not provided or provided not in settings.agent_api_keys:
        raise AuthenticationError("Invalid or missing agent API key")
    return provided


def owner_for_api_key(provided: str, settings: Settings | None = None) -> str | None:
    """Return the owner bound to an API key when API_KEY_OWNERS is configured.

    None means single-tenant mode (no per-owner isolation enforced).
    """
    settings = settings or get_settings()
    mapping = settings.api_key_owners
    if mapping is None:
        return None
    return mapping.get(provided)


def is_safe_external_url(
    url: str, *, allowed_hosts: set[str] | None, allow_private: bool = False
) -> bool:
    """SSRF guard: only http(s), DNS-resolvable host checked against allowlist when set.

    Blocks literal private/loopback/link-local IPs unless allow_private is True.
    """
    try:
        parsed = urlparse(url)
    except ValueError:
        return False
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        return False
    hostname = parsed.hostname.lower()
    if allowed_hosts is not None and hostname not in allowed_hosts:
        return False
    try:
        addr = ipaddress.ip_address(hostname)
        if not allow_private and (
            addr.is_private or addr.is_loopback or addr.is_link_local or addr.is_reserved
        ):
            return False
    except ValueError:
        # hostname, not an IP literal; allow (DNS rebinding mitigated by allowlist when configured)
        pass
    return True


def sign_callback_payload(body: bytes, secret: str, timestamp: int) -> str:
    """HMAC-SHA256 signature over '<timestamp>.<body>'."""
    mac = hmac.new(secret.encode(), f"{timestamp}.".encode() + body, hashlib.sha256)
    return mac.hexdigest()


def verify_callback_signature(
    body: bytes, secret: str, timestamp: int, signature: str, max_age_seconds: int = 300
) -> bool:
    import time

    if abs(int(time.time()) - timestamp) > max_age_seconds:
        return False
    expected = sign_callback_payload(body, secret, timestamp)
    return hmac.compare_digest(expected, signature)


def safe_filename(name: str, extension: str) -> str:
    """Build a filesystem-safe artifact filename; no path separators survive."""
    base = "".join(c if c.isalnum() or c in {"-", "_", "."} else "_" for c in name).strip("._")
    base = base[:60] or "app"
    ext = extension.lstrip(".")
    return f"{base}.{ext}"


def new_token(prefix: str = "build") -> str:
    return f"{prefix}_{secrets.token_hex(12)}"
