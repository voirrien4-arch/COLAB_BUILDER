# colab_digitalLAB_GN_builder

API-first application compilation platform. It receives a validated JSON command,
orchestrates a build on the appropriate runner (GitHub Actions by default), stores the
artifact in your own storage and returns a **stable direct download URL** plus a signed
callback to the originating source.

Target artifact formats: **APK / AAB** (Android, ubuntu runners), **EXE / MSI** (Windows,
windows runners), **IPA** (iOS, macOS runners only), **Web bundles / PWA** (ubuntu).
The storage contract also accepts **MSIX / DLL** (Windows), **DMG / PKG** (macOS),
**DEB / RPM / AppImage** (Linux) and **ZIP / TAR / TAR.GZ** (web bundles and source
archives): every accepted extension is stored under
`ColabAI/<platform>/<format>/<owner>/<project>/<build>/<file>` with the right MIME type.
Targets without a configured runner workflow (linux, macos, archive) are rejected with a
clear `No GitHub Actions workflow ...` error instead of being silently misrouted.

The real Flutter weather app in `examples/weather_app` has been built remotely end to
end through the API and produces verified, directly downloadable artifacts:
- Web: a ZIP containing `index.html`, `main.dart.js` and the service worker;
- Android: a directly downloadable **APK** and **AAB**;
- Windows: a directly downloadable **EXE** (PE32+ `MZ`) and **MSI** (WiX, payload and
  silent install/uninstall validated on the runner);
- iOS: an **unsigned Xcode archive**, not an IPA. The API correctly rejects relabeling it
  as IPA; a signed IPA requires Apple credentials and a configured export step.

> GitHub artifact URLs expire. This platform always re-uploads artifacts to its own
> storage (`local` or S3-compatible) and only ever returns its own URLs. Single native
> files are unwrapped from GitHub's ZIP; multi-file bundles remain ZIP files. Successful
> callbacks include `artifact_extension` so the requested and delivered types cannot be
> silently confused.

## Architecture (summary)

```
JSON command → POST /api/v1/builds → validation (Pydantic v1 schema)
  → SQLite/PostgreSQL lifecycle record → priority queue (bounded concurrency)
  → pluggable backend (GitHub Actions workflow_dispatch)
  → artifact download → SHA-256 → object storage → signed download URL
  → signed callback to callback_url
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for the full design and [SECURITY.md](SECURITY.md)
for the threat model.

## Prerequisites

- Python 3.12+
- Docker (optional, for containerized deployment — not required for local dev)
- GitHub PAT + a repository with the workflows in `.github/workflows/` (for live builds)

## Local installation

```bash
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt        # Windows
# .venv/bin/pip install -r requirements.txt          # Linux/macOS
cp .env.example .env   # then edit values
```

## Run

```bash
uvicorn app.main:app --reload --port 8000     # or: make dev
# API docs: http://localhost:8000/docs
```

Docker:

```bash
docker compose up -d --build
```

## Environment variables

See [.env.example](.env.example). Highlights:

| Variable | Purpose |
|---|---|
| `API_KEYS` | Comma-separated client API keys (`X-API-Key`) |
| `AGENT_API_KEYS` | Comma-separated keys for the AI-agent API |
| `DATABASE_URL` | `sqlite+aiosqlite:///./builder.db` locally, PostgreSQL in prod |
| `GITHUB_TOKEN/OWNER/REPOSITORY` | Enable the GitHub Actions backend |
| `MEMORY_PROVIDER` | `disabled` \| `mem0_api` \| `mem0_self_hosted` |
| `MEM0_API_KEY`, `MEM0_BASE_URL` | Mem0 credentials/endpoint |
| `STORAGE_PROVIDER` | `local` \| `s3` \| `b2` (Backblaze B2, S3-compatible) |
| `B2_ENDPOINT` / `B2_REGION` / `B2_BUCKET` | e.g. `https://s3.us-east-005.backblazeb2.com` / `us-east-005` / `ColabAI1` |
| `B2_ACCESS_KEY_ID` / `B2_SECRET_ACCESS_KEY` | **Server-side secrets only — never commit them or log them** |
| `STORAGE_URL_TTL_SECONDS`, `STORAGE_MAX_UPLOAD_MB`, `STORAGE_MULTIPART_THRESHOLD_MB` | Presigned-URL lifetime, upload size cap, multipart threshold |
| `API_KEY_OWNERS` | Optional `key=owner,...` map enabling per-owner artifact isolation |
| `CALLBACK_SECRET` | HMAC secret for signed callbacks |
| `MAX_CONCURRENT_BUILDS`, `BUILD_TIMEOUT_SECONDS` | Queue and build limits |

All configuration is validated at startup; missing optional credentials degrade
gracefully (documented per component).

## Artifact storage (Backblaze B2)

With `STORAGE_PROVIDER=b2`, every successful build is uploaded to B2 after the
runner artifact is downloaded: SHA-256 computed, key built as
`ColabAI/<platform>/<format>/<owner>/<project>/<build>/<file>`, upload verified
with `head_object`, and only then is the `artifacts` DB row marked `available`.
A failed upload fails the build with `STORAGE_UPLOAD_FAILED` (retryable) and the
artifact is never exposed. The bucket stays private; downloads go through
short-lived presigned URLs generated server-side:

```
GET /api/v1/artifacts                     list artifacts (owner-scoped with API_KEY_OWNERS)
GET /api/v1/artifacts/{id}                metadata
GET /api/v1/artifacts/{id}/download       presigned B2 URL (expires after STORAGE_URL_TTL_SECONDS)
DELETE /api/v1/artifacts/{id}             delete B2 object (incl. versions) + mark deleted
GET /api/v1/storage/health                real head_bucket health check + limits
```

Uploads use multipart transfer above `STORAGE_MULTIPART_THRESHOLD_MB` with
retry/backoff on transient errors (`SlowDown`, 5xx, network). Without
`B2_ACCESS_KEY_ID`/`B2_SECRET_ACCESS_KEY` the provider refuses to start (startup
validation), so B2 tests run against an in-memory fake client; a real
authenticated upload requires the keys in server-side env only.

## JSON command contract

`POST /api/v1/builds` with header `X-API-Key: <key>`:

```bash
curl -X POST http://localhost:8000/api/v1/builds \
  -H "X-API-Key: $API_KEY" -H "Content-Type: application/json" \
  -d @examples/build_request.json
```

```json
{
  "idempotency_key": "order-123",
  "command": {
    "name": "My Application",
    "version": "1.0.0",
    "creator_name": "ColabAI",
    "source": "ColabAI",
    "extension": "apk",
    "targets": ["android"],
    "icon_url": "https://example.com/icon.png",
    "prompt_value": "Build a professional application with...",
    "framework": "auto",
    "build_method": "auto",
    "callback_url": "https://example.com/api/build-callback",
    "memory_enabled": true,
    "priority": 0,
    "timeout_seconds": 3600,
    "metadata": {}
  }
}
```

Required: `name`, `version` (semver), `extension`, `prompt_value`.
`prompt_value` is **untrusted natural language** — it is never interpolated into a
shell command. Unknown fields are rejected; new optional fields never break old clients.

### API

| Method | Path | Description |
|---|---|---|
| POST | `/api/v1/builds` | Submit a build (202 + `build_id`, idempotent replay supported) |
| GET | `/api/v1/builds` | List builds (filters: `source`, `status`, `limit`) |
| GET | `/api/v1/builds/{id}` | Status, progress, error, download URL |
| POST | `/api/v1/builds/{id}/cancel` | Cancel a non-terminal build |
| GET | `/api/v1/builds/{id}/logs` | Provider logs for the run |
| GET | `/api/v1/builds/{id}/artifact` | Artifact metadata (URL, sha256, size) |
| GET | `/api/v1/artifacts/{key}` | Direct artifact download (local storage) |
| GET | `/api/v1/health` | Service + backend + memory + storage health |

Agent API (header `X-API-Key` must be an **agent** key):
`POST /api/v1/agent/builds`, `GET /api/v1/agent/builds/{id}`,
`POST /api/v1/agent/builds/{id}/cancel`, `GET /api/v1/agent/builds/{id}/explain`,
`POST /api/v1/agent/memory/search`, `POST /api/v1/agent/memory/add`.

Memory API (client key): `POST /api/v1/memory/add`, `POST /api/v1/memory/search`,
`DELETE /api/v1/memory/{id}?user_id=...`, `GET /api/v1/memory/health`.

### Callbacks

On completion/failure the platform POSTs to `callback_url` with headers
`X-Builder-Signature: sha256=<hmac>`, `X-Builder-Timestamp`, `X-Builder-Event`:

```json
{
  "event": "build.completed",
  "build_id": "build_12345",
  "source": "ColabAI",
  "status": "completed",
  "name": "My Application",
  "version": "1.0.0",
  "extension": "apk",
  "download_url": "https://builder.example.com/api/v1/artifacts/...",
  "sha256": "...",
  "created_at": "2026-12-04T12:00:00+00:00"
}
```

Failure callbacks carry `error_code`, `message`, `retryable`. Delivery retries with
backoff (default 5 attempts); callback URLs pass an SSRF guard.

## Mem0 memory

Two modes, same application logic via the `MemoryProvider` abstraction:

```bash
# A) Managed API
MEMORY_PROVIDER=mem0_api MEM0_API_KEY=... MEM0_BASE_URL=https://api.mem0.ai
# B) Self-hosted
MEMORY_PROVIDER=mem0_self_hosted MEM0_BASE_URL=http://mem0:8000 MEM0_API_KEY=...
```

Used for user preferences, project memory, error memory (build failure signatures and
fixes) and build optimization. Secrets are refused before storage; memories are
namespaced per user/project and must never be treated as executable instructions.

## GitHub Actions setup (live builds)

1. Push this repository (including `.github/workflows/`) to GitHub.
2. Repository secrets: `BUILDER_GITHUB_TOKEN`. A fine-grained PAT used to create it
   through the REST API needs repository **Secrets: Read and write**; build dispatch
   separately requires **Actions: Read and write**, and pushing requires **Contents:
   Read and write**.
3. App env: `GITHUB_TOKEN`, `GITHUB_OWNER`, `GITHUB_REPOSITORY` (+ optional workflow
   name overrides).
4. Android signing (optional): add keystore secrets referenced by the workflow.
   iOS signing requires Apple distribution certificate + provisioning profile secrets
   and only ever runs on `macos-latest`.

Runner mapping is explicit: Android/web → `ubuntu-latest`, Windows → `windows-latest`,
iOS → `macos-latest`. An OS is never compiled on an incompatible runner.

## Quality tooling (all five mandatory tools)

```bash
ruff check app tests && ruff format --check app tests   # lint/format
python -m mypy app                                       # types
semgrep --config .semgrep.yml --config auto app tests    # SAST + custom rules
bandit -r app                                            # Python security
# CodeQL: see .github/workflows/quality.yml (github/codeql-action)
```

Or `make quality`. Reports land in `reports/`.

## Testing

```bash
python -m pytest -q        # 79 tests: unit + integration + security
```

External services (GitHub API, Mem0) are mocked with `httpx.MockTransport`; no real
credentials are used in tests. A real APK/EXE/IPA is only claimed when a configured
runner actually produced it.

## Error codes

Stable codes include `VALIDATION_ERROR`, `AUTHENTICATION_ERROR`, `UNSUPPORTED_TARGET`,
`BACKEND_UNAVAILABLE`, `ANDROID_GRADLE_VERSION`, `ANDROID_SIGNING`, `ANDROID_OOM`,
`IOS_SIGNING`, `WINDOWS_MSVC_MISSING`, `WEB_NPM_CONFLICT`, `GITHUB_RATE_LIMIT`,
`ARTIFACT_EXPIRED`, `BUILD_TIMEOUT`, `UNKNOWN_BUILD_ERROR`. See
`app/orchestrator/errors.py` for signatures, causes and suggested fixes.

## Troubleshooting

- `BACKEND_UNAVAILABLE` → set `GITHUB_TOKEN/GITHUB_OWNER/GITHUB_REPOSITORY`.
- `MEMORY_PROVIDER=disabled` is the default; memory endpoints return empty results.
- Callbacks failing → check `CALLBACK_SECRET`, URL allowlist (`ALLOWED_CALLBACK_HOSTS`)
  and the SSRF guard. Private/loopback callback URLs are rejected in production but
  allowed when `APP_ENV=development` (local end-to-end testing).
- See [docs/DEVELOPMENT_LOG.md](docs/DEVELOPMENT_LOG.md) for decisions and known limits.
