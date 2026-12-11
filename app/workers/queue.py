"""In-process priority queue with bounded concurrency (asyncio backend).

A Redis/RQ backend can replace this module without touching the API layer:
only enqueue()/start()/stop() need to change.
"""

from __future__ import annotations

import asyncio
import heapq
import itertools
import logging
from collections.abc import Awaitable, Callable

from app.core.config import get_settings

log = logging.getLogger(__name__)

Handler = Callable[[str, dict], Awaitable[None]]


class AsyncBuildQueue:
    def __init__(self, handler: Handler, max_concurrent: int | None = None) -> None:
        settings = get_settings()
        self._handler = handler
        self._max = max_concurrent or settings.MAX_CONCURRENT_BUILDS
        self._counter = itertools.count()
        self._heap: list[tuple[int, int, str, dict]] = []
        self._pending: set[asyncio.Task[None]] = set()
        self._semaphore = asyncio.Semaphore(self._max)
        self._stopping = False

    async def enqueue(self, build_id: str, command_json: dict, priority: int = 0) -> None:
        # heapq is a min-heap: negate priority so higher priority runs first
        heapq.heappush(self._heap, (-priority, next(self._counter), build_id, command_json))
        self._dispatch()

    def _dispatch(self) -> None:
        while self._heap and not self._stopping:
            _, _, build_id, command_json = self._heap[0]
            if self._active_count() >= self._max:
                return
            heapq.heappop(self._heap)
            task = asyncio.create_task(self._run(build_id, command_json))
            self._pending.add(task)
            task.add_done_callback(self._on_done)

    def _on_done(self, task: asyncio.Task[None]) -> None:
        self._pending.discard(task)
        if task.cancelled():
            return
        exc = task.exception()
        if exc is not None:
            log.error("worker task failed", exc_info=exc, extra={"build_id": "unknown"})
        # a slot freed up: start the next queued build
        self._dispatch()

    def _active_count(self) -> int:
        return len(self._pending)

    async def _run(self, build_id: str, command_json: dict) -> None:
        async with self._semaphore:
            if self._stopping:
                return
            try:
                await self._handler(build_id, command_json)
            except Exception:
                log.exception("worker crashed on build", extra={"build_id": build_id})

    async def drain(self, timeout: float = 30.0) -> None:
        """Wait until all queued work finishes (used by tests/shutdown)."""
        self._stopping = True
        if self._pending:
            await asyncio.wait(self._pending, timeout=timeout)
        self._stopping = False
