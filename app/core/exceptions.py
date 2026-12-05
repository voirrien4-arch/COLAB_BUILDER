"""Centralized exception types and error codes."""

from __future__ import annotations

from typing import Any


class BuilderError(Exception):
    """Base error carrying a stable machine-readable code."""

    code: str = "INTERNAL_ERROR"
    status_code: int = 500

    def __init__(self, message: str, *, details: dict[str, Any] | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.details = details or {}


class ValidationError(BuilderError):
    code = "VALIDATION_ERROR"
    status_code = 422


class AuthenticationError(BuilderError):
    code = "AUTHENTICATION_ERROR"
    status_code = 401


class AuthorizationError(BuilderError):
    code = "AUTHORIZATION_ERROR"
    status_code = 403


class NotFoundError(BuilderError):
    code = "NOT_FOUND"
    status_code = 404


class ConflictError(BuilderError):
    code = "CONFLICT"
    status_code = 409


class RateLimitError(BuilderError):
    code = "RATE_LIMITED"
    status_code = 429


class UnsupportedTargetError(BuilderError):
    code = "UNSUPPORTED_TARGET"
    status_code = 422


class BackendUnavailableError(BuilderError):
    code = "BACKEND_UNAVAILABLE"
    status_code = 503


class BuildFailedError(BuilderError):
    code = "BUILD_FAILED"
    status_code = 502


class ArtifactValidationError(BuilderError):
    code = "ARTIFACT_INVALID"
    status_code = 502
