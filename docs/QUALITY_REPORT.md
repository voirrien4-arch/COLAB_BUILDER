# QUALITY REPORT (2026-12-04)

| Tool | Command | Result |
|---|---|---|
| Ruff | `ruff check app tests` + `ruff format --check app tests` | clean, 0 findings |
| Mypy | `python -m mypy app` | Success: no issues in 51 source files |
| Bandit | `bandit -r app` | No issues identified (2388 LOC) |
| Semgrep | `semgrep --config .semgrep.yml --config auto app tests` | 0 findings (127 targets) |
| CodeQL | Local CLI v2.27.6: `codeql database create reports/codeql-db --language=python` + `database analyze --format=sarif-latest` → `reports/codeql.sarif` = **0 results** (66 Python + 5 workflow files scanned). CI also runs `github/codeql-action` in `.github/workflows/quality.yml` | 0 findings |

Tests: `python -m pytest -q` → **54 tests, 0 failures, 0 errors, 0 skipped** (see `reports/pytest.xml`).

Note: CodeQL initially flagged `py/path-injection` in the artifact download route; fixed properly
(normalize with `os.path.realpath` + `startswith` containment check — the pattern CodeQL recognizes
as a safe-access guard), re-analyzed → 0 findings. No rules were disabled and no findings suppressed.

CI: `.github/workflows/quality.yml` runs all five tools on every push/PR.
