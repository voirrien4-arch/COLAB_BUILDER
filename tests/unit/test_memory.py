"""Unit tests for the memory providers (mocked HTTP, no real credentials)."""

import json

import httpx
import pytest

from app.memory.memory_service import get_memory_provider
from app.memory.providers.base import contains_forbidden_content
from app.memory.providers.disabled import DisabledMemoryProvider
from app.memory.providers.mem0_adapter import Mem0Adapter


def test_forbidden_content_detection():
    assert contains_forbidden_content("my api_key is 12345")
    assert contains_forbidden_content("the password for the keystore")
    assert not contains_forbidden_content("user prefers flutter for android")


@pytest.mark.asyncio
async def test_disabled_provider_is_noop():
    provider = DisabledMemoryProvider()
    assert await provider.add(user_id="u", text="hello") == ""
    assert await provider.search(user_id="u", query="hello") == []
    assert (await provider.health())["healthy"] is False


def _mock_mem0_client(handler) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.MockTransport(handler), base_url="https://mem0.test")


@pytest.mark.asyncio
async def test_mem0_adapter_add_and_search(monkeypatch):
    monkeypatch.setenv("MEM0_API_KEY", "mk")
    from app.core.config import get_settings

    get_settings.cache_clear()

    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append((request.method, request.url.path, request.read().decode()))
        if request.url.path == "/v1/memories/" and request.method == "POST":
            return httpx.Response(200, json={"results": [{"id": "m1"}]})
        if request.url.path == "/v1/memories/search/":
            return httpx.Response(
                200,
                json={
                    "results": [
                        {
                            "id": "m1",
                            "memory": "prefers flutter",
                            "score": 0.9,
                            "metadata": {"project_id": "p1"},
                        },
                        {
                            "id": "m2",
                            "memory": "other project memory",
                            "score": 0.8,
                            "metadata": {"project_id": "other"},
                        },
                    ]
                },
            )
        return httpx.Response(404)

    adapter = Mem0Adapter("mem0_api", client=_mock_mem0_client(handler))
    mem_id = await adapter.add(user_id="u1", text="prefers flutter", project_id="p1")
    assert mem_id == "m1"
    results = await adapter.search(user_id="u1", query="framework", project_id="p1")
    assert [r.text for r in results] == ["prefers flutter"]  # cross-project filtered out
    # identity payload: user_id top-level, project scoping inside metadata
    _, _, body = calls[0]
    payload = json.loads(body)
    assert payload["user_id"] == "u1"
    assert "project_id" not in payload
    assert payload["metadata"]["project_id"] == "p1"
    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_mem0_adapter_refuses_secrets(monkeypatch):
    monkeypatch.setenv("MEM0_API_KEY", "mk")
    from app.core.config import get_settings

    get_settings.cache_clear()
    adapter = Mem0Adapter(
        "mem0_self_hosted", client=_mock_mem0_client(lambda req: httpx.Response(200, json={}))
    )
    assert await adapter.add(user_id="u", text="store my password please") == ""
    get_settings.cache_clear()


def test_provider_selection():
    import os

    os.environ["MEMORY_PROVIDER"] = "disabled"
    from app.core.config import get_settings

    get_settings.cache_clear()
    assert isinstance(get_memory_provider(), DisabledMemoryProvider)
    get_settings.cache_clear()
