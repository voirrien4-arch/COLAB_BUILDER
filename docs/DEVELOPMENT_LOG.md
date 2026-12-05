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

## 2026-12-05 — GitHub deployment and real Android build

- Removed a real Mem0 API key from tracked `.env.example`; secrets remain only in gitignored
  `.env`. Rebuilt the unpublished local Git history so the key was never pushed. The exposed Mem0
  key must still be rotated in the Mem0 dashboard.
- Added CRLF-safe `.env` loading to `scripts/push_to_github.sh` and published commit `152cfe6` to
  `https://github.com/voirrien4-arch/COLAB_BUILDER` on `main`.
- Verified five active remote workflows: Android, Windows, iOS, web and quality.
- Remote quality run `47513013504` succeeded: Ruff, Mypy, Bandit, Semgrep, CodeQL and tests all
  completed successfully.
- Dispatched Android workflow run `47514092581`, which completed successfully on `ubuntu-latest`
  and produced `app-release.apk`. Downloaded and validated the GitHub artifact locally:
  `artifacts/manual-android-001/app-release.apk`, 43,085,153 bytes, SHA-256
  `0855c89697de9a27f5ff33fb92c61b1fd72c47faa09f0c2b0fd53ad4521fd22e`.
  This proves the Flutter sample APK build only; no production signing, EXE or IPA is claimed.
- Live adapter verification exposed HTTP 302 handling missing from artifact downloads. Added
  `follow_redirects=True`, a mocked regression test, and verified the corrected adapter against
  the real artifact (20,785,071-byte ZIP; identical APK checksum).
- Isolated the test suite from real `.env` credentials using `ENV_FILE=os.devnull` in
  `tests/conftest.py`. Full local suite: 55 passed, 0 failed, 0 skipped.
- Final local quality rerun: Ruff clean (66 files), Mypy clean (51 files), Bandit 0 findings,
  Semgrep 0 findings (297 rules/51 targets), CodeQL 0 findings (66 Python + 5 workflows).
- GitHub repository secret `BUILDER_GITHUB_TOKEN` was encrypted with PyNaCl 1.6.2/libsodium,
  created through the REST API and verified by listing repository secrets without reading its
  value. The fine-grained PAT has Contents, Actions and Secrets write access on this repository.
- Final remote quality run `47518536706` on commit `2068263` completed successfully with all six
  jobs; local and remote `main` matched after the push.
