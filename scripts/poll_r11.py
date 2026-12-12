import time

import httpx
from ops_common import ROOT, api_headers, load_jobs

BASE = "http://127.0.0.1:8000/api/v1"
TERMINAL = {"completed", "failed", "cancelled"}

jobs = load_jobs()
pending = {k: v["build_id"] for k, v in jobs.items() if k.endswith("-r11") and v.get("build_id")}

log_path = ROOT / "poll_r11.log"
with log_path.open("a", encoding="utf-8") as log:
    for i in range(1, 61):
        line_out = []
        for key, bid in list(pending.items()):
            try:
                resp = httpx.get(f"{BASE}/builds/{bid}", headers=api_headers(), timeout=20)
                status = resp.json().get("status")
                err = ""
                if status in TERMINAL:
                    err = " " + str(resp.json().get("error_code") or "")[:60]
            except Exception as exc:
                status, err = f"ERR:{type(exc).__name__}", ""
            line_out.append(f"{bid[:8]}:{status}{err}")
            if status in TERMINAL:
                log.write(f"FINAL {key} {bid} {status}{err}\n")
                log.flush()
                del pending[key]
        log.write(f"poll {i} -> {' '.join(line_out)}\n")
        log.flush()
        print(f"poll {i} -> {' '.join(line_out)}", flush=True)
        if not pending:
            log.write("ALL TERMINAL\n")
            break
        time.sleep(90)
