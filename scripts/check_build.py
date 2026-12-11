import sys

import httpx
from ops_common import api_headers

bid = sys.argv[1]
base = "http://127.0.0.1:8000/api/v1"
resp = httpx.get(f"{base}/builds/{bid}", headers=api_headers(), timeout=20)
data = resp.json()
print("status:", data.get("status"), "| error_code:", data.get("error_code"))
print("msg:", str(data.get("error_message") or data.get("message") or "")[:400])
logs = httpx.get(f"{base}/builds/{bid}/logs", headers=api_headers(), timeout=30)
print("=== logs (tail) ===")
print(logs.text[-4000:])
