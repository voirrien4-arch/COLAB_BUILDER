"""Unit tests for the GitHub Actions adapter with a mocked HTTP transport."""

import httpx
import pytest

from app.backends.github_actions.adapter import GitHubActionsBackend
from app.core.exceptions import BackendUnavailableError, BuildFailedError
from app.schemas.build import BuildCommandV1


def _cmd() -> BuildCommandV1:
    return BuildCommandV1.model_validate(
        {
            "name": "X",
            "version": "1.0.0",
            "extension": "apk",
            "prompt_value": "x",
        }
    )


def _client(handler) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        transport=httpx.MockTransport(handler), base_url="https://api.github.test"
    )


@pytest.mark.asyncio
async def test_submit_and_poll_success(monkeypatch):
    monkeypatch.setenv("GITHUB_TOKEN", "t")
    monkeypatch.setenv("GITHUB_OWNER", "o")
    monkeypatch.setenv("GITHUB_REPOSITORY", "r")
    from app.core.config import get_settings

    get_settings.cache_clear()

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/dispatches"):
            return httpx.Response(204)
        if "/actions/workflows/" in request.url.path and request.url.path.endswith("/runs"):
            return httpx.Response(
                200,
                json={
                    "workflow_runs": [
                        {"id": 99, "head_branch": "main", "display_title": "build-other"},
                        {"id": 42, "head_branch": "main", "display_title": "build-build_1"},
                    ]
                },
            )
        if request.url.path.endswith("/actions/runs/42"):
            return httpx.Response(
                200,
                json={
                    "status": "completed",
                    "conclusion": "success",
                    "html_url": "https://github.test/run/42",
                },
            )
        if request.url.path.endswith("/artifacts"):
            return httpx.Response(
                200,
                json={
                    "artifacts": [{"archive_download_url": "https://api.github.test/dl/app.apk"}]
                },
            )
        return httpx.Response(404)

    backend = GitHubActionsBackend(client=_client(handler))
    submission = await backend.submit_build(_cmd(), "build_1")
    assert submission.run_id == "42"
    info = await backend.get_build_status("42")
    assert info.status == "success"
    assert info.artifact_urls and info.artifact_urls[0].endswith("app.apk")
    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_dispatch_failure_raises(monkeypatch):
    monkeypatch.setenv("GITHUB_TOKEN", "t")
    monkeypatch.setenv("GITHUB_OWNER", "o")
    monkeypatch.setenv("GITHUB_REPOSITORY", "r")
    from app.core.config import get_settings

    get_settings.cache_clear()

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(422, json={"message": "Validation Failed"})

    backend = GitHubActionsBackend(client=_client(handler))
    with pytest.raises(BuildFailedError):
        await backend.submit_build(_cmd(), "build_2")
    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_missing_config_raises(monkeypatch):
    for var in ("GITHUB_TOKEN", "GITHUB_OWNER", "GITHUB_REPOSITORY"):
        monkeypatch.delenv(var, raising=False)
    from app.core.config import get_settings

    get_settings.cache_clear()
    backend = GitHubActionsBackend(client=_client(lambda r: httpx.Response(200)))
    with pytest.raises(BackendUnavailableError):
        await backend.submit_build(_cmd(), "build_3")
    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_download_artifact_follows_redirect(monkeypatch):
    monkeypatch.setenv("GITHUB_TOKEN", "t")
    monkeypatch.setenv("GITHUB_OWNER", "o")
    monkeypatch.setenv("GITHUB_REPOSITORY", "r")
    from app.core.config import get_settings

    get_settings.cache_clear()

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/artifacts/1/zip":
            return httpx.Response(302, headers={"Location": "https://cdn.github.test/app.zip"})
        if request.url.path == "/app.zip":
            return httpx.Response(200, content=b"artifact-content")
        return httpx.Response(404)

    backend = GitHubActionsBackend(client=_client(handler))
    content = await backend.download_artifact("https://api.github.test/artifacts/1/zip")
    assert content == b"artifact-content"
    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_download_artifact_retries_transient_timeout(monkeypatch):
    monkeypatch.setenv("GITHUB_TOKEN", "t")
    monkeypatch.setenv("GITHUB_OWNER", "o")
    monkeypatch.setenv("GITHUB_REPOSITORY", "r")
    import app.backends.github_actions.adapter as github_adapter
    from app.core.config import get_settings

    get_settings.cache_clear()
    attempts = 0

    async def no_sleep(_delay: float) -> None:
        return None

    monkeypatch.setattr(github_adapter.asyncio, "sleep", no_sleep)

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            raise httpx.ReadTimeout("temporary timeout", request=request)
        return httpx.Response(200, content=b"artifact-content")

    backend = GitHubActionsBackend(client=_client(handler))
    content = await backend.download_artifact("https://api.github.test/artifacts/1/zip")
    assert content == b"artifact-content"
    assert attempts == 2
    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_completed_failed_run_is_not_success(monkeypatch):
    monkeypatch.setenv("GITHUB_TOKEN", "t")
    monkeypatch.setenv("GITHUB_OWNER", "o")
    monkeypatch.setenv("GITHUB_REPOSITORY", "r")
    from app.core.config import get_settings

    get_settings.cache_clear()

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/actions/runs/43"):
            return httpx.Response(200, json={"status": "completed", "conclusion": "failure"})
        return httpx.Response(404)

    backend = GitHubActionsBackend(client=_client(handler))
    info = await backend.get_build_status("43")
    assert info.status == "failure"
    assert info.conclusion == "failure"
    assert info.artifact_urls == []
    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_selects_requested_artifact_type(monkeypatch):
    monkeypatch.setenv("GITHUB_TOKEN", "t")
    monkeypatch.setenv("GITHUB_OWNER", "o")
    monkeypatch.setenv("GITHUB_REPOSITORY", "r")
    from app.core.config import get_settings

    get_settings.cache_clear()

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/actions/runs/42"):
            return httpx.Response(200, json={"status": "completed", "conclusion": "success"})
        if request.url.path.endswith("/artifacts"):
            return httpx.Response(
                200,
                json={
                    "artifacts": [
                        {"name": "application-apk", "archive_download_url": "https://test/apk"},
                        {"name": "application-aab", "archive_download_url": "https://test/aab"},
                    ]
                },
            )
        return httpx.Response(404)

    backend = GitHubActionsBackend(client=_client(handler))
    info = await backend.get_build_status("42", "aab")
    assert info.artifact_urls == ["https://test/aab"]
    get_settings.cache_clear()


def test_workflow_for_unsupported_target_raises_clear_error():
    """Archive-only targets have no GitHub runner workflow: refuse explicitly,
    never silently fall back to another platform workflow."""
    backend = GitHubActionsBackend(client=_client(lambda r: httpx.Response(200)))
    for ext, target in [("tar", "archive"), ("gz", "archive")]:
        cmd = BuildCommandV1.model_validate(
            {"name": "X", "version": "1.0.0", "extension": ext, "prompt_value": "x"}
        )
        assert target in cmd.targets
        with pytest.raises(BackendUnavailableError, match="No GitHub Actions workflow"):
            backend._workflow_for(cmd)


def test_workflow_for_all_supported_targets():
    backend = GitHubActionsBackend(client=_client(lambda r: httpx.Response(200)))
    for ext in ("apk", "exe", "ipa", "web", "appimage", "deb", "rpm", "app", "dmg", "pkg"):
        cmd = BuildCommandV1.model_validate(
            {"name": "X", "version": "1.0.0", "extension": ext, "prompt_value": "x"}
        )
        wf = backend._workflow_for(cmd)
        assert wf and wf.endswith(".yml")
