"""Download completed build artifacts from B2 via fresh presigned URLs; verify SHA-256."""

import hashlib
import sys
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ops_common import ROOT, api_headers, load_jobs  # noqa: E402

BASE = "http://127.0.0.1:8000/api/v1"
DEST = Path(r"C:\Users\DELL\Desktop\mcamara")
DEST.mkdir(parents=True, exist_ok=True)


def download(key: str) -> None:
    jobs = load_jobs()
    bid = jobs[key]["build_id"]
    arts = httpx.get(f"{BASE}/artifacts", headers=api_headers(), params={"build_id": bid}, timeout=30).json()
    items = arts.get("artifacts") or arts.get("items") or arts
    if not items:
        print(f"{key}: NO ARTIFACT", flush=True)
        return
    art = items[0]
    art_id = art["artifact_id"] if isinstance(art, dict) else art
    meta = art if isinstance(art, dict) else {}
    fname = meta.get("file_name") or f"{key}.bin"
    expect_sha = meta.get("sha256")
    dl = httpx.get(f"{BASE}/artifacts/{art_id}/download", headers=api_headers(), timeout=30).json()
    url = dl.get("download_url") or dl.get("url")
    target = DEST / fname
    for attempt in range(1, 6):
        with httpx.stream("GET", url, timeout=120, follow_redirects=True) as resp:
            resp.raise_for_status()
            tmp = target.with_suffix(target.suffix + ".part")
            h = hashlib.sha256()
            size = 0
            with tmp.open("wb") as fh:
                for chunk in resp.iter_bytes(1 << 20):
                    fh.write(chunk)
                    h.update(chunk)
                    size += len(chunk)
        got = h.hexdigest()
        ok = expect_sha is None or got == expect_sha
        print(f"{key}: {fname} {size} bytes sha256={got} match={ok}", flush=True)
        if ok:
            tmp.replace(target)
            return
        print(f"  attempt {attempt}: sha mismatch or truncated, retrying", flush=True)
    print(f"{key}: FAILED after retries", flush=True)


if __name__ == "__main__":
    for key in sys.argv[1:]:
        download(key)
