import hashlib
from pathlib import Path

import httpx
from ops_common import api_headers

BASE = "http://127.0.0.1:8000/api/v1"
DEST = Path(r"C:\Users\DELL\Desktop\mcamara\Mcamara-1.0.0.zip")
bid = "build_f2c84b6c235aa0f2c70e38cc"  # original mcamara web build

arts = httpx.get(
    f"{BASE}/artifacts", headers=api_headers(), params={"build_id": bid}, timeout=30
).json()["artifacts"]
art = arts[0]
print({k: art.get(k) for k in ("artifact_id", "file_name", "size_bytes", "sha256")})
dl = httpx.get(
    f"{BASE}/artifacts/{art['artifact_id']}/download", headers=api_headers(), timeout=30
).json()
url = dl.get("download_url") or dl.get("url")
with httpx.stream("GET", url, timeout=180, follow_redirects=True) as resp:
    resp.raise_for_status()
    h = hashlib.sha256()
    with DEST.open("wb") as fh:
        for chunk in resp.iter_bytes(1 << 20):
            fh.write(chunk)
            h.update(chunk)
print(
    "size:", DEST.stat().st_size, "sha256:", h.hexdigest(), "match:", h.hexdigest() == art["sha256"]
)
