# DEVELOPMENT LOG

## 2026-12-04 — initial build

- Environment: Windows 10 (MINGW64), Python 3.12.10, git 2.53, node present.
  **Docker is NOT installed on this machine** → local dev uses SQLite + asyncio queue;
  Dockerfile/docker-compose provided but not executed here (documented limitation).
- Installed into `.venv`: fastapi, uvicorn, pydantic, pydantic-settings,
  sqlalchemy[asyncio], aiosqlite, greenlet, httpx, pytest, pytest-asyncio, ruff, mypy,
  bandit, semgrep.
- Implemented: config, schemas v1, models, build service + lifecycle, API routes
  (builds/agent/memory/system), middleware, orchestrator, GitHub Actions adapter,
  storage (local + S3 presign), callbacks, memory providers, agent service, error
  classifier, build plans + framework detection.
- Tests: 53 passing (unit, integration, security). External APIs mocked.
- Quality: ruff clean (check + format), mypy clean (51 files), bandit 0 issues,
  semgrep 0 findings (custom `.semgrep.yml` + `auto`).
- CodeQL: win64 CLI bundle v2.27.6 run locally on the project → `reports/codeql.sarif`,
  final result **0 findings** (after fixing the 3 `py/path-injection` hits in the
  artifact route with a realpath+startswith containment check). CI workflow
  `quality.yml` runs CodeQL via `github/codeql-action` on every push/PR.
- Final validation 2026-12-04: ruff check+format clean, mypy clean (51 files),
  bandit 0 issues, semgrep 0 findings (custom + auto), CodeQL 0 findings,
  pytest 54/54 passing.
- Live smoke test: uvicorn on localhost, POST /api/v1/builds accepted (202),
  idempotent replay returned the same build_id, bad key → 401, bad version → 422,
  unconfigured backend → build transitions queued → failed with UNSUPPORTED_TARGET.
- Known limitations: no Docker daemon locally (compose untested on this host);
  RQ/Redis queue backend scaffolded but not exercised (no Redis locally);
  real APK/EXE/IPA compilation requires configured GitHub runners + credentials.
