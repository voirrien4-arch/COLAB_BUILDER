# QUALITY REPORT (2026-12-05)

| Tool | Command | Final result |
|---|---|---|
| Ruff | `ruff check app tests` + `ruff format --check app tests` | clean, 0 findings; 68 files formatted |
| Mypy | `python -m mypy app` | Success: no issues in 52 source files |
| Bandit | `bandit -r app` | No issues identified (2449 LOC), 0 skipped files |
| Semgrep | `semgrep --config .semgrep.yml --config auto app tests` | 0 findings; 297 rules on 52 targets |
| CodeQL | Local CLI v2.27.6: `codeql database create reports/codeql-db --language=python --overwrite` + `database analyze --format=sarif-latest` → `reports/codeql.sarif` | **0 results**; 68 Python + 5 workflow files scanned |

Tests: `python -m pytest --junitxml=reports/pytest.xml` → **65 passed, 0 failed, 0 skipped**.

No rules were disabled and no findings were suppressed. Earlier CodeQL `py/path-injection`
findings in the artifact route were fixed with normalized real-path containment and re-analyzed
to zero results.

Live artifact validation led to three additional fixes, each with regression coverage:
- follow GitHub's HTTP 302 redirect to temporary artifact storage;
- retry only transient download failures (network errors, timeouts, HTTP 429/5xx), with a longer
  read timeout for large artifacts;
- normalize GitHub's outer ZIP so native files and multi-file bundles are stored under their real
  delivered type, with the checksum calculated over the actual delivered bytes.

Remote GitHub quality runs `47513013504`, `47518536706`, `47521093715` and `47523900901` all
completed successfully with Ruff, Mypy, Bandit, Semgrep, CodeQL and tests. The real Android, Web,
Windows and unsigned iOS build runs are recorded in `DEVELOPMENT_LOG.md` together with verified
artifact checksums.
