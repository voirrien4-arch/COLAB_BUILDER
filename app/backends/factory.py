"""Backend selection: explicit build_method first, then configuration-based default."""

from __future__ import annotations

from app.backends.base import BuildBackend
from app.backends.github_actions.adapter import GitHubActionsBackend
from app.core.config import get_settings
from app.core.exceptions import UnsupportedTargetError
from app.schemas.build import BuildCommandV1


def select_backend(command: BuildCommandV1, backend: BuildBackend | None = None) -> BuildBackend:
    """Pick a backend. An injected backend (tests) wins; then explicit method; then default."""
    if backend is not None:
        return backend
    method = command.build_method
    settings = get_settings()
    if method in {"auto", "github_actions"}:
        if settings.GITHUB_TOKEN and settings.GITHUB_OWNER and settings.GITHUB_REPOSITORY:
            return GitHubActionsBackend()
        if method == "github_actions":
            raise UnsupportedTargetError(
                "build_method=github_actions requested but GitHub credentials are not configured"
            )
    raise UnsupportedTargetError(
        "No build backend available: configure GitHub Actions credentials or inject a backend"
    )
