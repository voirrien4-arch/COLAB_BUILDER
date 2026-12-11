import sys

import httpx

sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parent))
from ops_common import api_headers, load_jobs

jobs = load_jobs()
keys = sys.argv[1:] or list(jobs)
for key in keys:
    v = jobs.get(key)
    if not v or not v.get("build_id"):
        print(f"{key}: no build_id")
        continue
    bid = v["build_id"]
    d = httpx.get(
        f"http://127.0.0.1:8000/api/v1/builds/{bid}", headers=api_headers(), timeout=20
    ).json()
    print(key, bid[:12], d.get("status"), d.get("error_code"), str(d.get("error_message"))[:160])
