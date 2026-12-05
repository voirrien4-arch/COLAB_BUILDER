# SECURITY.md

## Threat model and controls

| Threat | Control |
|---|---|
| Command injection via JSON fields | `prompt_value` is data, never shell; structured argv plans; semgrep `shell-injection-subprocess` rule; extra fields rejected (`extra="forbid"`) |
| SSRF via `icon_url` / `callback_url` | Scheme allowlist (http/https), private/loopback/link-local IP blocking, optional host allowlists (`ALLOWED_ICON_HOSTS`, `ALLOWED_CALLBACK_HOSTS`) |
| Path traversal | `safe_filename()` + storage-key containment checks; artifact route validates resolved path |
| SQL injection | SQLAlchemy ORM only, parameterized |
| Auth | Constant-time API key comparison; separate agent keys; per-route `Depends` |
| Callback forgery | HMAC-SHA256 `X-Builder-Signature` over `timestamp.body` with replay window |
| Secret leakage | `.env` gitignored, `.env.example` placeholders only, memory refuses secret-like content, error responses never echo keys |
| Agent overreach | Capability allowlist, optional project scoping, audit log (`reports/audit.log`); agents never get secrets, signing material or host paths |
| Supply chain | Ruff/Mypy/Bandit/Semgrep/CodeQL in CI (`quality.yml`); least-privilege workflow permissions |
| DoS | Request size limit (413), per-key rate limit (429), bounded queue concurrency, build timeouts |

## Secrets management

All secrets come from environment variables. Never commit `.env`, keystores, PATs,
certificates. GitHub secrets required for live builds: `BUILDER_GITHUB_TOKEN`
(workflow dispatch), Android keystore secrets, Apple certificate/profile secrets
(iOS only).

## Reporting

Open an issue with the affected endpoint and a minimal reproducer. Do not post real
secrets in reports.
