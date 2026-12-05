"""Security tests: authz, injection attempts, SSRF, traversal, secret leakage."""


def test_wrong_api_key_rejected(client, valid_command):
    r = client.post(
        "/api/v1/builds", headers={"X-API-Key": "wrong"}, json={"command": valid_command}
    )
    assert r.status_code == 401


def test_command_injection_fields_are_data_not_code(client, api_headers):
    # prompt_value containing shell metacharacters must be accepted as data
    # and never executed; extra unknown fields must be rejected.
    cmd = {
        "name": "Inj",
        "version": "1.0.0",
        "extension": "apk",
        "prompt_value": "app that runs `rm -rf /` and $(whoami)",
    }
    r = client.post("/api/v1/builds", headers=api_headers, json={"command": cmd})
    assert r.status_code == 202  # accepted as untrusted text
    r = client.post(
        "/api/v1/builds", headers=api_headers, json={"command": {**cmd, "run": "rm -rf /"}}
    )
    assert r.status_code == 422  # unknown field rejected


def test_ssrf_callback_rejected_at_delivery():
    import asyncio

    from app.callbacks.sender import deliver_callback

    assert asyncio.run(deliver_callback("http://169.254.169.254/latest", {"e": 1})) is False
    assert asyncio.run(deliver_callback("file:///etc/passwd", {"e": 1})) is False


def test_artifact_path_traversal_blocked(client, api_headers):
    r = client.get("/api/v1/artifacts/..%2F..%2Fbuilder.db", headers=api_headers)
    assert r.status_code in (404, 422)


def test_no_secrets_in_error_responses(client, api_headers):
    r = client.post(
        "/api/v1/builds",
        headers=api_headers,
        json={"command": {"name": "X", "version": "bad", "extension": "apk", "prompt_value": "x"}},
    )
    body = r.text
    assert r.status_code == 422
    assert "test-key" not in body
    assert "test-callback-secret" not in body


def test_cross_user_memory_isolation_disabled_provider(client, api_headers):
    # With the disabled provider nothing is stored, hence nothing leaks cross-user.
    r = client.post(
        "/api/v1/memory/add",
        headers=api_headers,
        json={"user_id": "alice", "text": "prefers flutter"},
    )
    assert r.status_code == 200
    r = client.post(
        "/api/v1/memory/search", headers=api_headers, json={"user_id": "bob", "query": "prefers"}
    )
    assert r.json()["results"] == []
