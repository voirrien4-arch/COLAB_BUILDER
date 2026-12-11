import sys

import httpx
from ops_common import api_headers, load_jobs, save_jobs

PROMPT = (
    "Mcamara local-bank task tracker Flutter app (offline-first tasks/goals, "
    "currencies FG/FCA, geolocation country detection, progress logging, "
    "timetable, lessons photos, share, notifications)."
)


def submit(idem: str) -> str | None:
    cmd = {
        "name": "Mcamara",
        "version": "1.0.0",
        "creator_name": "Mcamara",
        "source": "ColabAI",
        "prompt_value": PROMPT,
        "extension": "gz",
        "targets": ["linux"],
        "framework": "flutter",
        "build_method": "auto",
        "callback_url": "https://example.com/cb",
        "memory_enabled": True,
        "priority": 5,
        "metadata": {"source_subdirectory": "examples/mcamara", "project_name": "mcamara"},
    }
    resp = httpx.post(
        "http://127.0.0.1:8000/api/v1/builds",
        headers={**api_headers(), "Content-Type": "application/json"},
        timeout=30,
        json={"command": cmd, "idempotency_key": idem},
    )
    bid = resp.json().get("build_id")
    print(idem, resp.status_code, bid, flush=True)
    jobs = load_jobs()
    jobs[idem] = {"status": resp.status_code, "build_id": bid, "body": resp.json()}
    save_jobs(jobs)
    return bid


if __name__ == "__main__":
    submit(sys.argv[1] if len(sys.argv) > 1 else "mcamara-linux-targz-r7")
