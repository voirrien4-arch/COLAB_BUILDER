import sys
import time

import httpx

from ops_common import github_headers

h = github_headers()
run_id = sys.argv[1]
r = httpx.get(
    f"https://api.github.com/repos/voirrien4-arch/COLAB_BUILDER/actions/runs/{run_id}/artifacts",
    headers=h, timeout=30,
)
arts = r.json()["artifacts"]
print("artifacts:", [(a["name"], a["size_in_bytes"]) for a in arts])
url = arts[0]["archive_download_url"]
t0 = time.time()
try:
    with httpx.stream(
        "GET", url, headers=h, timeout=httpx.Timeout(30.0, read=60.0), follow_redirects=True
    ) as resp:
        print("status:", resp.status_code, "final url host:", resp.url.host)
        total = 0
        for chunk in resp.iter_bytes(1 << 20):
            total += len(chunk)
            if time.time() - t0 > 90:
                break
    print(f"downloaded {total} bytes in {time.time() - t0:.1f}s")
except Exception as exc:
    print(f"FAILED after {time.time() - t0:.1f}s: {type(exc).__name__}: {exc}")
