# CONTRIBUTING.md

1. Fork, create a feature branch, keep changes small and tested.
2. Run `make quality` (ruff + mypy + bandit + semgrep + pytest) before pushing.
3. CodeQL runs in CI on every PR (`.github/workflows/quality.yml`).
4. Never add real secrets, keystores or tokens to the repo or to tests.
5. Update `CHANGELOG.md` and docs for any contract change; keep schema changes
   backward compatible (new optional fields only).
