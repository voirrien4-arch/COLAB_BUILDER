# QUALITY REPORT (2026-12-08, final)

All five mandatory tools were installed, configured and **executed** on the final code.
No rule was disabled and no finding was suppressed; the only accepted findings are the two
documented LOW Bandit hits below.

| Tool | Exact command executed | Files analyzed | Findings | Final result |
|---|---|---|---|---|
| Ruff | `.venv/Scripts/python.exe -m ruff check app scripts tests` + `ruff format --check app scripts tests` | 71 files | 0 | clean, all formatted |
| Mypy | `.venv/Scripts/python.exe -m mypy app` | 53 source files | 0 | Success: no issues |
| Semgrep | `semgrep scan --config auto --config p/python --config p/security-audit app scripts tests --json` | 56 targets | 0 | 0 findings |
| Bandit | `bandit -r app scripts -q -f json` | 2,726 LOC | 2 LOW | accepted (see below) |
| CodeQL | `quality` GitHub workflow (`github/codeql-action`) on commits `85eb9e6`, `1f9eac2`, `70a7fc8`, `d393039` | Python + workflows | 0 | runs `47952066643`, `47955970586`, `48100750045`, `48108389754` all `success` |

Accepted Bandit findings (documented, not suppressed):
- `B404 import subprocess` and `B603 subprocess_without_shell_equals_true` in
  `scripts/prepare_flutter_source.py` — the script invokes `flutter.bat`/`flutter` with a
  fixed argument list (no shell), inside a disposable build workspace. No user-controlled
  string reaches the command line.

Tests: `.venv/Scripts/python.exe -m pytest tests -q` → **79 passed, 0 failed, 0 skipped**
(unit + integration + security; external services mocked with `httpx.MockTransport`).

Live end-to-end validation of the real weather app (`examples/weather_app`) through the
API is recorded with artifact checksums in `docs/DEVELOPMENT_LOG.md`: Web ZIP, Android
APK + AAB, Windows EXE + MSI all completed and re-downloaded with matching SHA-256; the
unsigned iOS archive was correctly rejected as an IPA substitute.
