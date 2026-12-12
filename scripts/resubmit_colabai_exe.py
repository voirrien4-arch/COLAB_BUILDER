import httpx

from ops_common import api_headers, load_jobs, save_jobs

cmd = {
    "name": "ColabAI",
    "version": "1.0.0",
    "extension": "exe",
    "prompt_value": (
        "Package the ColabAI web frontend (Vite/React) as a portable Windows EXE using Electron."
    ),
    "creator_name": "ColabAI",
    "source": "ColabAI",
    "targets": ["windows"],
    "framework": "electron",
    "build_method": "auto",
    "callback_url": "http://127.0.0.1:9000/callback",
    "memory_enabled": True,
    "metadata": {
        "source_subdirectory": "examples/colabai_pc/fontend",
        "source_ref": "main",
        "project_name": "my_app",
    },
    "source_code_reference": "https://github.com/voirrien4-arch/COLAB_BUILDER",
}
resp = httpx.post(
    "http://127.0.0.1:8000/api/v1/builds",
    headers={**api_headers(), "Content-Type": "application/json"},
    timeout=30,
    json={"command": cmd, "idempotency_key": "colabai-exe-r2"},
)
print(resp.status_code, resp.text[:300])
jobs = load_jobs()
jobs["colabai-exe-r2"] = {
    "status": resp.status_code,
    "build_id": resp.json().get("build_id"),
    "body": resp.json(),
}
save_jobs(jobs)
