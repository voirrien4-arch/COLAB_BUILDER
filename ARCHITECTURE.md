# ARCHITECTURE.md

## Overview

`colab_digitalLAB_GN_builder` is an API-first compilation platform. Clients submit a
versioned JSON command; the platform validates it, persists a lifecycle record, queues
the build with bounded concurrency, delegates compilation to a pluggable backend,
stores the artifact in its own storage and notifies the source via a signed callback.

## Module map

| Module | Responsibility |
|---|---|
| `app/core` | Settings (env-validated), JSON logging, exceptions, security primitives |
| `app/schemas` | Versioned JSON contract (`BuildCommandV1`, response models) |
| `app/models` | SQLAlchemy async persistence (`BuildRecord`) + engine/session factory |
| `app/services` | Build CRUD + lifecycle state machine (`TRANSITIONS`) |
| `app/api` | FastAPI routes, dependencies (API keys), middleware (size limit, rate limit), centralized error handlers |
| `app/orchestrator` | Build engine: drives lifecycle, polls backend, classifies errors |
| `app/workers` | Priority queue with semaphore-bounded concurrency (asyncio backend; RQ/Redis pluggable) |
| `app/backends` | `BuildBackend` interface + GitHub Actions adapter (factory selects by config/method) |
| `app/builders` | Framework detection + per-platform `BuildPlan` (structured argv, runner mapping) |
| `app/memory` | `MemoryProvider` abstraction: disabled / mem0_api / mem0_self_hosted + `MemoryService` facade |
| `app/agents` | Agent integration layer: scoped capabilities, project scoping, audit log |
| `app/storage` | Artifact storage: local disk or S3-compatible with SigV4 presigned URLs |
| `app/callbacks` | Signed callback delivery with retries and SSRF guard |

## Build lifecycle

`queued → preparing → building → packaging → uploading → completed` (or `failed` /
`cancelled` from any active state; `failed → queued` only on explicit retry).
Transitions are enforced by a state graph in `app/services/build_service.py` and persisted
in the database, so state survives restarts.

## Key decisions

- **No shell interpolation of JSON fields.** `prompt_value` travels as data inside the
  workflow input payload; workflows execute fixed argv commands only.
- **GitHub artifact URLs are temporary**, so artifacts are downloaded immediately and
  re-uploaded to configured storage; clients only see storage URLs (presigned for S3).
  `orchestrator/artifacts.py` unwraps single native files, preserves required multi-file
  bundles as ZIP and refuses to relabel an unsigned Xcode archive as IPA.
- **Runner honesty:** Android/web → ubuntu, Windows → windows, iOS → macOS. Signing is
  separated from compilation (plans carry `needs_signing`).
- **Memory is contextual, not authoritative:** Mem0 content is filtered (secrets
  refused), namespaced per user/project, and never executed.
- **Degraded modes are explicit:** missing GitHub creds → `BACKEND_UNAVAILABLE`;
  missing Mem0 creds → `disabled` provider; local storage → dev only.

## Scaling

Swap `app/workers/queue.py` (asyncio) for an RQ/Celery worker on Redis
(`QUEUE_BACKEND=rq`, `REDIS_URL`), and `DATABASE_URL` for PostgreSQL. API and workers
are separate processes in production.
