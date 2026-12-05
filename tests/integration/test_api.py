"""Integration tests: full API submission, idempotency, cancel, agent API."""

from typing import ClassVar

from app.backends.base import BuildBackend, BuildStatusInfo, BuildSubmission


class FakeBackend(BuildBackend):
    """In-memory backend used to exercise the orchestrator end-to-end."""

    name = "fake"
    submitted: ClassVar[list[str]] = []

    async def submit_build(self, command, build_id: str) -> BuildSubmission:
        FakeBackend.submitted.append(build_id)
        return BuildSubmission(run_id="run-1", backend=self.name)

    async def get_build_status(
        self, run_id: str, requested_extension: str | None = None
    ) -> BuildStatusInfo:
        return BuildStatusInfo(status="success", artifact_urls=["https://fake.test/artifact.apk"])

    async def cancel_build(self, run_id: str) -> bool:
        return True

    async def download_artifact(self, artifact_url: str) -> bytes:
        return b"A" * 1024  # valid non-empty artifact

    async def get_backend_health(self) -> dict:
        return {"healthy": True}


def test_health_endpoint(client):
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["memory_provider"] == "disabled"


def test_submit_requires_api_key(client, valid_command):
    r = client.post("/api/v1/builds", json={"command": valid_command})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "AUTHENTICATION_ERROR"


def test_submit_and_idempotent_replay(client, api_headers, valid_command):
    r1 = client.post(
        "/api/v1/builds",
        headers=api_headers,
        json={"command": valid_command, "idempotency_key": "idem-1"},
    )
    assert r1.status_code == 202
    r2 = client.post(
        "/api/v1/builds",
        headers=api_headers,
        json={"command": valid_command, "idempotency_key": "idem-1"},
    )
    assert r2.status_code == 202
    assert r1.json()["build_id"] == r2.json()["build_id"]
    assert r2.json()["idempotent_replay"] is True


def test_malformed_json_rejected(client, api_headers):
    r = client.post(
        "/api/v1/builds", headers=api_headers, json={"command": {"name": "X"}}
    )  # missing required fields
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"


def test_get_status_and_cancel(client, api_headers, valid_command):
    # the client fixture stubs the worker, so builds stay queued deterministically
    r = client.post("/api/v1/builds", headers=api_headers, json={"command": valid_command})
    build_id = r.json()["build_id"]
    r = client.get(f"/api/v1/builds/{build_id}", headers=api_headers)
    assert r.status_code == 200
    assert r.json()["status"] in {"queued", "failed", "preparing", "building"}
    r = client.get("/api/v1/builds/unknown", headers=api_headers)
    assert r.status_code == 404
    r = client.post(f"/api/v1/builds/{build_id}/cancel", headers=api_headers)
    assert r.status_code == 200
    assert r.json()["status"] == "cancelled"
    # cancelling again is a conflict
    r = client.post(f"/api/v1/builds/{build_id}/cancel", headers=api_headers)
    assert r.status_code == 409


def test_agent_api_requires_agent_key(client, valid_command):
    r = client.post("/api/v1/agent/builds", json={"command": valid_command})
    assert r.status_code == 401
    r = client.post(
        "/api/v1/agent/builds",
        headers={"X-API-Key": "test-key"},  # client key is not an agent key
        json={"command": valid_command},
    )
    assert r.status_code == 401


def test_agent_submit_and_read(client, agent_headers, valid_command):
    r = client.post("/api/v1/agent/builds", headers=agent_headers, json={"command": valid_command})
    assert r.status_code == 202
    build_id = r.json()["build_id"]
    r = client.get(f"/api/v1/agent/builds/{build_id}", headers=agent_headers)
    assert r.status_code == 200
    assert r.json()["build_id"] == build_id


def test_memory_endpoints_with_disabled_provider(client, api_headers):
    r = client.post(
        "/api/v1/memory/search", headers=api_headers, json={"user_id": "u1", "query": "framework"}
    )
    assert r.status_code == 200
    assert r.json()["results"] == []
    r = client.get("/api/v1/memory/health", headers=api_headers)
    assert r.status_code == 200
    assert r.json()["provider"] == "disabled"
