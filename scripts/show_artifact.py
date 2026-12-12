import sys

import httpx

from ops_common import api_headers

bid = sys.argv[1]
r = httpx.get(
    "http://127.0.0.1:8000/api/v1/artifacts", headers=api_headers(), params={"build_id": bid}, timeout=30
)
for a in r.json()["artifacts"]:
    print({k: a.get(k) for k in ("file_name", "extension", "size_bytes", "sha256", "platform")})
