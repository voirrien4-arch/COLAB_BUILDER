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

## 2026-12-05 — Web, Windows and unsigned iOS validation

- Fixed all non-Android Flutter workflows to create their platform project before building.
  Removed the iOS fallback that hid the initial unsigned-build error and attempted an
  unconfigured signed build. The iOS workflow now packages only `Runner.xcarchive.zip` and
  never labels it as IPA.
- Remote quality run `47523900901` for workflow commit `b3b779d` completed successfully.
- Real Web run `47524156791` succeeded on Ubuntu. Downloaded and verified the 13,975,482-byte
  ZIP with `index.html`, `main.dart.js` and `flutter_service_worker.js`; SHA-256
  `64fe18688f08a8b303550a0860e6435b011025e68f86e68dcb43c3a1713a6bbc`.
- Real Windows run `47524160161` succeeded on Windows. Downloaded and verified the 11,072,581-byte
  runtime bundle, including `runner.exe` (90,624-byte PE) and `flutter_windows.dll`. ZIP SHA-256
  `09521626e9972a80a5878319aaae137f096a0f27d275e65f7354c11c7f452d70`;
  EXE SHA-256 `38bdb835e2a83342a8efdb6b92da0fdbeb6dc0863d888f04c68179c5ef570bef`.
- Real iOS run `47524166474` succeeded on macOS. Downloaded and verified the unsigned
  `Runner.xcarchive.zip` (40,703,610 bytes), its `Info.plist` and 74,896-byte Mach-O application
  binary. SHA-256 `2854cb77d5ad9b14c877de1f946c8327bf87f3861094829272545a4e20de4b1a`.
  No IPA was present. Apple signing credentials and a signed export step remain necessary.
- Real multi-artifact downloads exposed a transient `ReadTimeout`. GitHub downloads now use a
  180-second read timeout and at most three attempts with backoff only for network timeouts,
  connection errors, HTTP 429 and transient 5xx responses. A mocked retry regression test passes.
- Added `app/orchestrator/artifacts.py`: single APK/AAB/IPA and standalone EXE/MSI files are
  unwrapped from GitHub ZIP archives; Web and multi-file Windows releases remain ZIP bundles;
  unsigned Xcode archives are rejected when IPA was requested. Callbacks now include the actual
  `artifact_extension`. End-to-end storage verification confirms the APK bytes, size and checksum,
  not the outer GitHub ZIP, are persisted.
- Made the orchestrator integration test initialize its own database so it also passes alone.
- Final local validation: 65 passed, 0 failed, 0 skipped. Ruff clean (68 files), Mypy clean
  (52 files), Bandit 0 findings (2449 LOC), Semgrep 0 findings (297 rules/52 targets), CodeQL
  0 findings. No rules were disabled or findings suppressed.

## 2026-12-08 — Final end-to-end validation of the real weather app (all platforms)

The real Flutter weather app (`examples/weather_app`, Open-Meteo API, city search,
geolocation, hourly + 7-day forecasts) was submitted through `POST /api/v1/builds`
exactly like an external client would (envelope + `idempotency_key`, `X-API-Key`,
`source_code_reference` → this repository, `metadata.source_subdirectory=examples/weather_app`).

Verified deliverables (each re-downloaded through the API and SHA-256 checked):
- Web ZIP `build_f3a214e247e20121c759e552` (run `47649612689`, success): 14,168,224 bytes,
  SHA-256 `0bedaffa30e5022eba95e1240f8716077e6dd7dd678b1244ef92aa806a9b2d2d`;
  served locally at `http://127.0.0.1:8080/` (HTTP 200, `main.dart.js` 2,613,638 bytes,
  live Open-Meteo request observed: `temperature_2m=27.7`).
- Android APK `build_b51ccd23d1d42283cff15561`: 49,463,425 bytes,
  SHA-256 `8dc14f3380b3e27f4459284f0f4acc6badc9e63718988d2d1f8933d8663a2fa9`
  (`AndroidManifest.xml`, `classes.dex`, native libs present).
- Android AAB `build_04ca59fb00ec9e06c60001e6`: 49,409,083 bytes,
  SHA-256 `3446d837cbe989d9be16f8a86fa76f4012bb6ed59d3a033afe694f020917634f`
  (valid bundle, `BundleConfig` present).
- Windows EXE `build_e1b6ad36bec783a5dbee389c` (run `47956120011`, success): 90,624 bytes,
  SHA-256 `5a32262331fb749ac36cbf5eeef6538b48bcee0f2ac8ba1fc6388ce2672bb741`, PE magic `MZ`.
- Windows MSI `build_8225ee6547e6ea2ac4f683e4` (run `48109632890`, success): 11,804,672 bytes,
  SHA-256 `47eadaa54579c3634748b003853bc1787176d64bed6684de214942b022d0c9c8`, OLE compound
  magic `D0CF11E0`; WiX payload contains `weather_app.exe` (verified by extracting the MSI
  with lessmsi on the runner) and silent install/uninstall exit codes are validated.
- iOS (unsigned, proven): build `build_83cc9e6b773db3938c26f00a`, macOS run `47915118916`
  produced `Runner.xcarchive` (Mach-O binary present, 157.7 MB); the API marked the `ipa`
  request `ARTIFACT_INVALID` instead of relabeling the archive. Signed IPA remains blocked
  on Apple credentials (certificate P12, password, provisioning profile, Team ID).

Fixes applied during this validation round (each with local checks green):
- Windows workflow: MSI is only built for `msi` requests (`build_msi` input); MSI payload
  validation now extracts with `lessmsi` (its second CLI arg is a file filter, not a target
  dir) and the real `msiexec /i` + `/x` cycle validates exit codes.
- Artifact download retries now cover `httpx.RemoteProtocolError` ("Server disconnected
  without sending a response") via `httpx.TransportError`; such failures are classified
  `NETWORK_TRANSIENT` with `retryable=true`.
- Callback SSRF guard still blocks private/loopback URLs in production, but allows them when
  `APP_ENV=development` so local end-to-end callbacks can be tested.

Quality on commit `d001955`: Ruff clean (71 files), Mypy clean (53 files), pytest 79 passed,
Semgrep 0 findings, Bandit 2 known LOW (`B404`/`B603` in `scripts/prepare_flutter_source.py`,
fixed argv, documented), CodeQL green via the `quality` workflow (runs `47952066643`,
`47955970586`, `48100750045`, `48108389754` all success).

## 2026-12-08 — ColabAI PC (EXE Electron) depuis une archive ZIP locale

- The user's local archive `colabAI, version pc.zip` (Vite + React + TS frontend,
  Node/TS backend) was ingested into `examples/colabai_pc/` and pushed so the
  GitHub runner can check it out; no secrets were present in the archive.
- New workflow `.github/workflows/build-windows-electron.yml` (windows-latest):
  `npm ci --ignore-scripts` → `npm run dist:win` (vite build with `--base=./` +
  electron-builder `--win portable`) → single portable EXE uploaded as `application-exe`.
- Backend routes `targets=["windows"]` + `framework="electron"` to that workflow via
  `GITHUB_WORKFLOW_WINDOWS_ELECTRON`; the `build_msi` input is only sent to the Flutter
  Windows workflow (422 otherwise).
- Root cause of the repeated `npm ci` crashes ("Exit handler never called"): the
  project's lockfile resolved tarballs to an internal mirror (`npm.mirrors.msh.team`)
  unreachable from runners; 226 URLs rewritten to `registry.npmjs.org`, verified with a
  clean local `npm ci` (937 packages).
- Result: build `build_39d3c6fb9d7d48341b2874a1`, run `48174124387` success,
  `ColabAI-1.0.0.exe` 80,535,355 bytes, SHA-256
  `27de6f3b25e04f10eb7b278a453be07e43912b37356c6472c12d6f0212cb050a`, valid PE (`MZ`),
  `build.completed` callback delivered; EXE copied to the user's Desktop for testing.

## 2026-12-09 — Backblaze B2 as central artifact storage
- `app/storage/b2.py`: boto3 SigV4 provider (lazy client, adaptive retries, multipart
  TransferConfig, exponential-backoff retry on transient codes, head_object verify
  after upload, presigned GET with TTL, version-aware delete, abort incomplete
  multipart, real head_bucket health). Keys:
  `ColabAI/<platform>/<format>/<owner>/<project>/<build>/<file>` with sanitized parts.
- `artifacts` table + `artifact_service`; orchestrator `_deliver` uploads to B2 and
  marks the artifact available ONLY after verified upload; failure =>
  `STORAGE_UPLOAD_FAILED` (retryable), nothing exposed.
- API: `GET /artifacts`, `GET /artifacts/{id}`, `GET /artifacts/{id}/download`
  (presigned), `DELETE /artifacts/{id}`, `GET /storage/health`;
  `API_KEY_OWNERS` enables per-owner isolation (403 cross-owner, tested).
- Verification: 98 pytest passed locally (13 new B2 unit tests with in-memory fake,
  orchestrator B2 delivery + upload-failure integration, artifacts API + owner
  isolation); ruff check/format clean; mypy clean; semgrep 0 findings (164 rules);
  bandit: app/ clean, 2 documented LOW in scripts/prepare_flutter_source.py;
  CI `quality` run 48367125886 on 7d6280a: tests/ruff/mypy/bandit/semgrep/codeql all
  success. B2 endpoint https://s3.us-east-005.backblazeb2.com reachable (HTTP 405 on
  unauthenticated HEAD = alive).
- BLOCKER: no `B2_ACCESS_KEY_ID`/`B2_SECRET_ACCESS_KEY` in local `.env` (verified:
  zero B2_* entries) => authenticated real-bucket tests not possible from here.
  Activate with STORAGE_PROVIDER=b2 + the 4 B2_* vars in server-side env only.
- Fix during CI: boto3 was only in requirements.txt; CI installs `-e .[dev]`, so it
  is now also in pyproject dependencies (commit 7d6280a).

## 2026-12-10 — Mem0 live verification + mcamara mission
- Mem0 adapter fixed against the real managed API (api.mem0.ai):
  health probed via GET /v1/memories/ (no /health route) -> {"healthy":true,"http":200};
  add returns the queued event id (real id d708f333-85e6-4ca7-ae99-b2d1460eaa0b);
  search answers a bare list and project scoping moved to metadata (bare top-level
  project_id is rejected with 400). Live semantic search returned 5 scored results.
- examples/mcamara: new Flutter app (local multi-currency bank FG/FCA, tasks,
  objectives with remaining days, geolocation country detection, daily/weekly
  reminder notifications, timetable with alarms, lessons by photo with subject
  picker, sharing). Conditional notification import (real on Android/iOS, stub
  on web/Windows) keeps every platform buildable.
- First build batch failed: flutter create scaffolded test/widget_test.dart
  referencing a non-existent MyApp. Fix: ship our own test/widget_test.dart
  (flutter create never overwrites existing files). Resubmitted all 5 formats
  (web/apk/aab/exe/msi) as -2 builds on 822859a; artifacts go to Backblaze B2.

## 2026-12-10 — mcamara build iterations (lessons recorded for Mem0 error memory)
- v1: flutter create scaffolded a broken test/widget_test.dart (expects MyApp) ->
  ship our own test/widget_test.dart in the example source.
- v2: flutter_local_notifications 18.x (runner-resolved) required
  uiLocalNotificationDateInterpretation on zonedSchedule -> pinned ^23.0.4.
- v3: timezone ^0.10.0 conflicted with FLN 23.x (needs ^0.11.0) -> FLUTTER_PUB_CONFLICT.
- v4: FLN 23.x is fully named-parameter API (initialize(settings:), show(id:...),
  zonedSchedule(id:/scheduledDate:/notificationDetails:), cancel(id:)) ->
  rewrote lib/local_notify_mobile.dart accordingly.
- v5 submitted on d45487d (web/apk/aab/exe/msi). Artifacts -> B2 on completion.

## 2026-12-10 — Android desugaring fix + restart recovery (747b382)
- Root cause of mcamara apk/aab failures: `flutter_local_notifications` 23.x pulls
  androidx.core 1.19.0 which requires core library desugaring; `:app:checkReleaseAarMetadata`
  failed. Fix: prepare_flutter_source.py now appends an `android { compileOptions {
  isCoreLibraryDesugaringEnabled = true; Java 17 } }` + `coreLibraryDesugaring(desugar_jdk_libs:2.1.5)`
  block to the generated android/app/build.gradle.kts (idempotent).
- web build v6 failed locally (GH run succeeded) due to transient artifact download -> resubmit.
- exe/msi stuck in `queued` after an API restart: added recover_after_restart()
  (re-enqueue queued, mark in-flight INTERRUPTED_BY_RESTART retryable). Verified live.
- Added ANDROID_DESUGARING error signature; silenced aiosqlite DEBUG flood.

## 2026-12-11 — AGP 9 new-DSL lesson (8395571)
- Flutter stable now ships AGP 9.0 (newDsl=true default). The legacy `android {}`
  (BaseAppModuleExtension) is a hard script-compilation error under the OLD DSL.
- Pinning android.newDsl=false made it WORSE (forces old DSL -> errors).
  Fix: let AGP 9 use its default new DSL; the desugaring patch only appends a
  compileOptions(isCoreLibraryDesugaringEnabled)+desugar_jdk_libs block valid in
  both DSLs, and avoids the deprecated kotlinOptions block.
- Server process kept getting killed externally mid-build -> added
  scripts/run_server.sh supervisor loop; recovery marks in-flight builds
  INTERRUPTED_BY_RESTART (retryable) and re-enqueues queued ones.
- v8 web build COMPLETED end-to-end: artifact in B2, pre-signed URL, SHA-256
  verified locally (Mcamara-1.0.0.zip, 14265781 bytes).

## 2026-12-11 — mcamara delivered (all formats) on a781e7c
- Final root causes fixed for Android on Flutter stable/AGP 9:
  compileSdk 37 (FLN 23.x + androidx.core 1.19), core-library desugaring,
  JDK 21 + lintVital disabled (lint crash List.removeLast on JDK 17).
- Delivered to C:\Users\DELL\Desktop\mcamara (SHA-256 verified vs B2 records):
  web zip 8fe7eb70..., apk 47983938..., aab 68576bdc..., exe 2f735130...,
  msi cabf1db1..., windows bundle zip 11a14b71... (runnable Windows app).
- Restart recovery + supervised server (scripts/run_server.sh) proved live.
- 113 unit/integration tests pass; ruff + mypy clean.
