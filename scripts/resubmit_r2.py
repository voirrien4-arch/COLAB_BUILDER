import httpx
from ops_common import api_headers, load_jobs, save_jobs

PROMPT = (
    "Mcamara local-bank task tracker Flutter app (offline-first tasks/goals, "
    "currencies FG/FCA, geolocation country detection, progress logging, "
    "timetable, lessons photos, share, notifications)."
)
BASE = {
    "name": "Mcamara",
    "version": "1.0.0",
    "creator_name": "Mcamara",
    "source": "ColabAI",
    "prompt_value": PROMPT,
    "framework": "flutter",
    "build_method": "auto",
    "callback_url": "https://example.com/cb",
    "memory_enabled": True,
    "priority": 5,
    "metadata": {"source_subdirectory": "examples/mcamara", "project_name": "mcamara"},
}
JOBS = [
    ("mcamara-linux-appimage-r2", "appimage", ["linux"]),
    ("mcamara-linux-deb-r2", "deb", ["linux"]),
    ("mcamara-linux-rpm-r2", "rpm", ["linux"]),
    ("mcamara-linux-targz-r2", "gz", ["linux"]),
    ("mcamara-macos-app-r2", "app", ["macos"]),
    ("mcamara-macos-pkg-r2", "pkg", ["macos"]),
]
jobs = load_jobs()
for idem, ext, targets in JOBS:
    cmd = {**BASE, "extension": ext, "targets": targets}
    resp = httpx.post(
        "http://127.0.0.1:8000/api/v1/builds",
        headers={**api_headers(), "Content-Type": "application/json"},
        timeout=30,
        json={"command": cmd, "idempotency_key": idem},
    )
    body = resp.json()
    jobs[idem] = {"status": resp.status_code, "build_id": body.get("build_id"), "body": body}
    print(f"{idem}: HTTP {resp.status_code} -> {body.get('build_id')}", flush=True)
save_jobs(jobs)
