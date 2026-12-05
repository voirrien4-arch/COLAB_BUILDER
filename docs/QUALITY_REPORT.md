# QUALITY REPORT (2026-12-05)

| Tool | Command | Result |
|---|---|---|
| Ruff | `ruff check app tests` + `ruff format --check app tests` | clean, 0 findings; 66 files formatted |
| Mypy | `python -m mypy app` | Success: no issues in 51 source files |
| Bandit | `bandit -r app` | No issues identified (2390 LOC), 0 skipped files |
| Semgrep | `semgrep --config .semgrep.yml --config auto app tests` | 0 findings; 297 rules on 51 targets |
| CodeQL | Local CLI v2.27.6: `codeql database create reports/codeql-db --language=python --overwrite` + `database analyze --format=sarif-latest` → `reports/codeql.sarif` | **0 results**; 66 Python + 5 workflow files scanned |

Tests: `python -m pytest --junitxml=reports/pytest.xml` → **55 passed, 0 failed, 0 skipped**.

CodeQL initially flagged `py/path-injection` in the artifact download route; this was fixed with
normalized real-path containment and re-analyzed to 0 findings. No rules were disabled and no
findings were suppressed.

A live GitHub artifact test exposed an HTTP 302 handling defect in the GitHub Actions adapter.
`download_artifact()` now follows GitHub's redirect to temporary storage, with a mocked regression
test and verification against the real Android artifact. The real download returned the expected
20,785,071-byte ZIP and APK SHA-256 `0855c89697de9a27f5ff33fb92c61b1fd72c47faa09f0c2b0fd53ad4521fd22e`.

Remote CI: GitHub Actions run `47513013504` completed successfully with all six jobs: Ruff, Mypy,
Bandit, Semgrep, CodeQL and tests. `.github/workflows/quality.yml` runs all five tools on every
push/PR.
