"""Shared helpers for one-off operational scripts (submit/poll/check builds)."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load_env() -> dict[str, str]:
    env: dict[str, str] = {}
    for line in (ROOT / ".env").read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            env[key.strip()] = value.strip()
    return env


def api_key() -> str:
    return load_env()["API_KEYS"].split(",")[0].strip()


def api_headers() -> dict[str, str]:
    return {"X-API-Key": api_key()}


def github_headers() -> dict[str, str]:
    return {
        "Authorization": f"Bearer {load_env()['GITHUB_TOKEN'].strip()}",
        "Accept": "application/vnd.github+json",
    }


def load_jobs() -> dict:
    return json.loads((ROOT / "linux_macos_builds.json").read_text(encoding="utf-8"))


def save_jobs(jobs: dict) -> None:
    (ROOT / "linux_macos_builds.json").write_text(
        json.dumps(jobs, indent=2, ensure_ascii=False), encoding="utf-8"
    )
