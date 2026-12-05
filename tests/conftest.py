"""Shared test fixtures: isolated settings, temp-file DB, ASGI client."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

os.environ["ENV_FILE"] = os.devnull
os.environ.setdefault("APP_ENV", "test")
os.environ.setdefault("API_KEYS", "test-key")
os.environ.setdefault("AGENT_API_KEYS", "test-agent-key")
# file-based sqlite: in-memory + StaticPool breaks across pytest-asyncio event loops
_TEST_DB = Path(tempfile.gettempdir()) / "gnb-tests.db"
if _TEST_DB.exists():
    _TEST_DB.unlink()  # fresh database for every test session
os.environ.setdefault("DATABASE_URL", "sqlite+aiosqlite:///" + str(_TEST_DB))
os.environ.setdefault("MEMORY_PROVIDER", "disabled")
os.environ.setdefault("STORAGE_PROVIDER", "local")
os.environ.setdefault("CALLBACK_SECRET", "test-callback-secret")


@pytest.fixture()
def tmp_storage(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setenv("STORAGE_DIR", str(tmp_path / "artifacts"))
    monkeypatch.setenv("DOWNLOAD_URL_BASE", "http://testserver")
    from app.core.config import get_settings

    get_settings.cache_clear()
    yield tmp_path / "artifacts"
    get_settings.cache_clear()


@pytest.fixture()
def client(tmp_storage: Path):
    from app.main import create_app

    app = create_app()
    with TestClient(app) as c:
        # API tests never execute real builds; the orchestrator is tested
        # directly in tests/integration/test_orchestrator.py.
        async def _noop_handler(build_id: str, command_json: dict) -> None:
            return None

        c.app.state.queue._handler = _noop_handler
        yield c


@pytest.fixture()
def api_headers() -> dict[str, str]:
    return {"X-API-Key": "test-key"}


@pytest.fixture()
def agent_headers() -> dict[str, str]:
    return {"X-API-Key": "test-agent-key"}


@pytest.fixture()
def valid_command() -> dict:
    return {
        "name": "Demo App",
        "version": "1.0.0",
        "creator_name": "Tester",
        "source": "ColabAI",
        "extension": "apk",
        "targets": ["android"],
        "prompt_value": "A simple counter application",
        "callback_url": "https://example.com/api/build-callback",
    }
