"""GitHub Actions workflow_dispatch backend.

Submits builds via the GitHub REST API, tracks workflow run IDs, polls status,
lists artifacts, downloads them (they are temporary) and re-uploads them to the
configured object storage. Never returns a raw GitHub artifact URL to clients.
"""

from __future__ import annotations

import asyncio
import io
import logging
import zipfile
from typing import Any

import httpx

from app.backends.base import BuildBackend, BuildStatusInfo, BuildSubmission
from app.backends.github_actions.sources import resolve_source_inputs
from app.core.config import get_settings
from app.core.exceptions import BackendUnavailableError, BuildFailedError
from app.schemas.build import BuildCommandV1

log = logging.getLogger(__name__)

WORKFLOW_FOR_TARGET = {
    "android": "GITHUB_WORKFLOW_ANDROID",
    "windows": "GITHUB_WORKFLOW_WINDOWS",
    "ios": "GITHUB_WORKFLOW_IOS",
    "web": "GITHUB_WORKFLOW_WEB",
    "linux": "GITHUB_WORKFLOW_LINUX",
    "macos": "GITHUB_WORKFLOW_MACOS",
}

STATUS_MAP = {
    "queued": "queued",
    "in_progress": "running",
    "waiting": "queued",
    "requested": "queued",
    "pending": "queued",
    "completed": "success",
}
PREFERRED_ARTIFACTS = {
    "apk": "application-apk",
    "aab": "application-aab",
    "exe": "application-exe",
    "msi": "application-msi",
    "msix": "application-msix",
    "dll": "application-dll",
    "ipa": "application-ipa",
    "dmg": "application-dmg",
    "pkg": "application-pkg",
    "deb": "application-deb",
    "rpm": "application-rpm",
    "appimage": "application-appimage",
    "app": "application-app.zip",
    "web": "application-web.zip",
    "zip": "application-web.zip",
    "tar": "application-source.tar",
    "gz": "application-linux.tar.gz",
}

CONCLUSION_MAP = {
    "success": "success",
    "failure": "failure",
    "cancelled": "cancelled",
    "timed_out": "failure",
    "skipped": "cancelled",
}


class GitHubActionsBackend(BuildBackend):
    name = "github_actions"

    def __init__(self, client: httpx.AsyncClient | None = None) -> None:
        self._client = client

    def _settings(self):
        return get_settings()

    def _require_config(self) -> tuple[str, str, str, str]:
        s = self._settings()
        if not (s.GITHUB_TOKEN and s.GITHUB_OWNER and s.GITHUB_REPOSITORY):
            raise BackendUnavailableError(
                "GitHub Actions backend is not configured "
                "(GITHUB_TOKEN/GITHUB_OWNER/GITHUB_REPOSITORY missing)"
            )
        return s.GITHUB_TOKEN, s.GITHUB_OWNER, s.GITHUB_REPOSITORY, s.GITHUB_API_BASE

    async def _http(self) -> httpx.AsyncClient:
        if self._client is None:
            token, _, _, base = self._require_config()
            self._client = httpx.AsyncClient(
                base_url=base,
                headers={
                    "Authorization": f"Bearer {token}",
                    "Accept": "application/vnd.github+json",
                    "X-GitHub-Api-Version": "2022-11-28",
                },
                timeout=httpx.Timeout(30.0, read=180.0),
            )
        return self._client

    def _workflow_for(self, command: BuildCommandV1) -> str:
        s = self._settings()
        target = command.targets[0] if command.targets else "android"
        attr = WORKFLOW_FOR_TARGET.get(target)
        if attr is None:
            raise BackendUnavailableError(
                f"No GitHub Actions workflow is configured for target '{target}' "
                f"(extension '{command.extension}'). Supported targets: "
                f"{sorted(WORKFLOW_FOR_TARGET)}. 'archive' artifacts can be delivered "
                "to storage by a self-hosted or docker backend."
            )
        if target == "windows" and command.framework == "electron":
            attr = "GITHUB_WORKFLOW_WINDOWS_ELECTRON"
        return getattr(s, attr)

    async def submit_build(self, command: BuildCommandV1, build_id: str) -> BuildSubmission:
        _token, owner, repo, _ = self._require_config()
        workflow = self._workflow_for(command)
        source = resolve_source_inputs(command, f"{owner}/{repo}")
        client = await self._http()
        inputs: dict[str, object] = {
            "build_id": build_id,
            "command_json": command.normalized_json(),
            "source_repository": source.repository,
            "source_ref": source.ref,
            "source_subdirectory": source.subdirectory,
            "project_name": source.project_name,
        }
        if workflow == self._settings().GITHUB_WORKFLOW_WINDOWS:
            inputs["build_msi"] = command.extension == "msi"
        target = command.targets[0] if command.targets else ""
        if target == "linux":
            inputs["linux_format"] = {"gz": "tar.gz", "tar": "tar.gz"}.get(
                command.extension, command.extension
            )
        if target == "macos":
            inputs["macos_format"] = "app" if command.extension == "app" else command.extension
        payload = {"ref": "main", "inputs": inputs}
        try:
            resp = await client.post(
                f"/repos/{owner}/{repo}/actions/workflows/{workflow}/dispatches", json=payload
            )
        except (httpx.TimeoutException, httpx.NetworkError, httpx.TransportError) as exc:
            raise BackendUnavailableError(
                f"GitHub API unreachable during dispatch: {type(exc).__name__}"
            ) from exc
        if resp.status_code == 503:
            raise BackendUnavailableError("GitHub API unavailable (rate limit or outage)")
        if resp.status_code not in (200, 201, 204):
            raise BuildFailedError(
                f"workflow_dispatch failed with HTTP {resp.status_code}: {resp.text[:300]}"
            )
        run_id = ""
        for attempt in range(15):
            try:
                runs = await client.get(
                    f"/repos/{owner}/{repo}/actions/workflows/{workflow}/runs",
                    params={"event": "workflow_dispatch", "per_page": 10},
                )
            except (httpx.TimeoutException, httpx.NetworkError, httpx.TransportError):
                runs = None
            if runs is not None and runs.status_code == 200:
                wanted = f"build-{build_id}"
                for run in runs.json().get("workflow_runs", []):
                    title = run.get("display_title") or run.get("name") or ""
                    if wanted in title and run.get("id"):
                        run_id = str(run["id"])
                        break
            if run_id:
                break
            if attempt < 14:
                await asyncio.sleep(2)
        log.info("github workflow dispatched", extra={"build_id": build_id})
        return BuildSubmission(
            run_id=run_id or f"workflow:{workflow}",
            backend=self.name,
            details={"workflow": workflow},
        )

    async def get_build_status(
        self, run_id: str, requested_extension: str | None = None
    ) -> BuildStatusInfo:
        _, owner, repo, _ = self._require_config()
        try:
            client = await self._http()
            if run_id.startswith("workflow:"):
                return BuildStatusInfo(status="queued", details={"workflow": run_id})
            resp = await client.get(f"/repos/{owner}/{repo}/actions/runs/{run_id}")
        except httpx.TransportError as exc:
            # TransportError covers NetworkError, TimeoutException and
            # ProtocolError (e.g. RemoteProtocolError "Server disconnected").
            raise BackendUnavailableError(f"GitHub API unreachable: {type(exc).__name__}") from exc
        if resp.status_code != 200:
            raise BackendUnavailableError(f"Cannot read run {run_id}: HTTP {resp.status_code}")
        data = resp.json()
        status = STATUS_MAP.get(data.get("status", ""), "running")
        conclusion = CONCLUSION_MAP.get(data.get("conclusion") or "")
        if status == "success" and conclusion is None:
            conclusion = "success"
        # GitHub reports `status=completed` for failed runs too; the conclusion
        # is the authoritative terminal state and must not be read as success.
        if status == "success" and conclusion in {"failure", "cancelled"}:
            status = conclusion
        artifacts: list[str] = []
        if status == "success":
            art = await client.get(f"/repos/{owner}/{repo}/actions/runs/{run_id}/artifacts")
            if art.status_code == 200:
                entries = art.json().get("artifacts", [])
                preferred_name = PREFERRED_ARTIFACTS.get(requested_extension or "")
                preferred = [a for a in entries if a.get("name") == preferred_name]
                selected = preferred or entries
                artifacts = [a["archive_download_url"] for a in selected]
        return BuildStatusInfo(
            status=status,
            conclusion=conclusion,
            logs_url=data.get("html_url"),
            artifact_urls=artifacts,
            details={"run_id": run_id},
        )

    async def cancel_build(self, run_id: str) -> bool:
        _, owner, repo, _ = self._require_config()
        client = await self._http()
        if run_id.startswith("workflow:"):
            return False
        resp = await client.post(f"/repos/{owner}/{repo}/actions/runs/{run_id}/cancel")
        return resp.status_code in (200, 202)

    async def download_artifact(self, artifact_url: str) -> bytes:
        _, _owner, _repo, _ = self._require_config()
        client = await self._http()
        error = "unknown download error"
        # Signed storage URLs can trickle slowly; allow long per-read stalls.
        dl_timeout = httpx.Timeout(60.0, read=900.0)
        for attempt in range(8):
            try:
                # GitHub's API URL redirects to a temporary signed storage URL.
                resp = await client.get(artifact_url, follow_redirects=True, timeout=dl_timeout)
                if resp.status_code == 200:
                    return resp.content
                error = f"HTTP {resp.status_code}"
                if resp.status_code not in {429, 500, 502, 503, 504}:
                    break
            except (httpx.TimeoutException, httpx.TransportError) as exc:
                # TransportError covers NetworkError (connect/read/write) and
                # ProtocolError such as RemoteProtocolError ("Server disconnected
                # without sending a response"); both are transient here.
                error = type(exc).__name__
            if attempt < 7:
                await asyncio.sleep(min(1.0 * (2**attempt), 15.0))
        raise BuildFailedError(f"Artifact download failed after retries: {error}")

    async def get_logs(self, run_id: str) -> str:
        _, owner, repo, _ = self._require_config()
        client = await self._http()
        if run_id.startswith("workflow:"):
            return ""
        logs_url = f"/repos/{owner}/{repo}/actions/runs/{run_id}/logs"
        resp = await client.get(logs_url, follow_redirects=True)
        if resp.status_code != 200:
            return f"(logs unavailable: HTTP {resp.status_code})"
        try:
            with zipfile.ZipFile(io.BytesIO(resp.content)) as archive:
                return "\n".join(
                    archive.read(name).decode("utf-8", errors="replace")
                    for name in archive.namelist()
                )
        except zipfile.BadZipFile:
            return resp.text

    async def get_backend_health(self) -> dict[str, Any]:
        try:
            _token, owner, repo, _ = self._require_config()
        except BackendUnavailableError as exc:
            return {"healthy": False, "reason": str(exc)}
        client = await self._http()
        resp = await client.get(f"/repos/{owner}/{repo}")
        return {"healthy": resp.status_code == 200, "http": resp.status_code}
