"""FastAPI application entrypoint."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app import __version__
from app.agents.service import agent_service_from_env
from app.api.exception_handlers import register_exception_handlers
from app.api.middleware.ratelimit import RateLimitMiddleware
from app.api.middleware.request_size import RequestSizeLimitMiddleware
from app.api.routes import agent, artifacts, builds, memory, system
from app.core.config import get_settings
from app.core.exceptions import BuilderError
from app.core.logging import configure_logging
from app.models.base import get_session_factory, init_db
from app.orchestrator.engine import Orchestrator
from app.schemas.build import BuildCommandV1
from app.services import build_service
from app.workers.queue import AsyncBuildQueue

log = logging.getLogger(__name__)


async def _handle_build(build_id: str, command_json: dict) -> None:
    command = BuildCommandV1.model_validate(command_json)
    await Orchestrator().run_build(build_id, command)


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging("DEBUG" if settings.APP_ENV == "development" else "INFO")

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        problems = settings.validate_startup()
        for problem in problems:
            log.error("config problem: %s", problem)
        if problems and settings.APP_ENV == "production":
            raise BuilderError("Invalid production configuration", details={"problems": problems})
        await init_db()
        app.state.queue = AsyncBuildQueue(_handle_build)
        app.state.agent_service = agent_service_from_env()
        async with get_session_factory()() as session:
            pending = await build_service.recover_after_restart(session)
        for record in pending:
            await app.state.queue.enqueue(record.build_id, record.command_json, record.priority)
        if pending:
            log.info("re-enqueued queued builds after restart", extra={"count": len(pending)})
        log.info("application started", extra={"version": __version__})
        yield
        await app.state.queue.drain(timeout=10)

    app = FastAPI(title=settings.APP_NAME, version=__version__, lifespan=lifespan)
    register_exception_handlers(app)
    app.add_middleware(RequestSizeLimitMiddleware)
    app.add_middleware(RateLimitMiddleware)

    prefix = settings.API_PREFIX
    app.include_router(builds.router, prefix=prefix)
    app.include_router(agent.router, prefix=prefix)
    app.include_router(memory.router, prefix=prefix)
    app.include_router(artifacts.router, prefix=prefix)
    app.include_router(system.router, prefix=prefix)
    return app


app = create_app()
