"""Reject oversized request bodies before parsing."""

from __future__ import annotations

from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from app.core.config import get_settings


class RequestSizeLimitMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        limit = get_settings().MAX_REQUEST_BYTES
        cl = request.headers.get("content-length")
        if cl is not None and int(cl) > limit:
            return JSONResponse(
                {"error": {"code": "PAYLOAD_TOO_LARGE", "message": "Request body exceeds limit"}},
                status_code=413,
            )
        return await call_next(request)
