"""Submit real mcamara Linux/macOS builds through the public API, like an external user."""

import sys

import httpx
from ops_common import api_headers, load_jobs, save_jobs

BASE = "http://127.0.0.1:8000/api/v1"
PROMPT = (
    "Mcamara local-bank task tracker: offline-first Flutter app with tasks/goals, "
    "multi-currency (FG, FCA...), geolocation-based country detection, daily/weekly "
    "progress logging, schedule/timetable module, lessons photo capture, share feature, "
    "rich local notifications."
)
BASE_CMD = {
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
    ("mcamara-linux-appimage", "appimage", ["linux"]),
    ("mcamara-linux-deb", "deb", ["linux"]),
    ("mcamara-linux-rpm", "rpm", ["linux"]),
    ("mcamara-linux-targz", "gz", ["linux"]),
    ("mcamara-macos-app", "app", ["macos"]),
    ("mcamara-macos-dmg", "dmg", ["macos"]),
    ("mcamara-macos-pkg", "pkg", ["macos"]),
]

jobs = load_jobs()
with httpx.Client(timeout=30) as client:
    for idem, ext, targets in JOBS:
        cmd = {**BASE_CMD, "extension": ext, "targets": targets}
        resp = client.post(
            f"{BASE}/builds",
            headers={**api_headers(), "Content-Type": "application/json"},
            json={"command": cmd, "idempotency_key": idem},
        )
        body = resp.json()
        jobs[idem] = {"status": resp.status_code, "build_id": body.get("build_id"), "body": body}
        print(f"{idem}: HTTP {resp.status_code} -> build_id={body.get('build_id')}", flush=True)
save_jobs(jobs)
sys.exit(0 if all(v.get("build_id") for v in jobs.values()) else 1)
