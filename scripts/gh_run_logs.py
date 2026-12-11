import io
import sys
import zipfile

import httpx
from ops_common import github_headers

suffix = sys.argv[1]  # build_id, e.g. 89449fb7494db3f38f3a6be5
tail = int(sys.argv[2]) if len(sys.argv) > 2 else 120
h = github_headers()
repo = "voirrien4-arch/COLAB_BUILDER"
runs = httpx.get(
    f"https://api.github.com/repos/{repo}/actions/runs?per_page=30", headers=h, timeout=30
).json()["workflow_runs"]
run = next(r for r in runs if suffix in r["name"])
print("run:", run["id"], run["name"], run["status"], run["conclusion"])
jobs = httpx.get(
    f"https://api.github.com/repos/{repo}/actions/runs/{run['id']}/jobs", headers=h, timeout=30
).json()["jobs"]
for job in jobs:
    print("job:", job["name"], job["conclusion"])
    for step in job.get("steps", []):
        if step["conclusion"] in ("failure", "cancelled"):
            print("  FAILED STEP:", step["name"])

resp = httpx.get(
    f"https://api.github.com/repos/{repo}/actions/runs/{run['id']}/logs",
    headers=h,
    timeout=60,
    follow_redirects=True,
)
archive = zipfile.ZipFile(io.BytesIO(resp.content))
for name in archive.namelist():
    if name.endswith(".txt"):
        data = archive.read(name).decode("utf-8", "replace")
        print(f"===== {name} (tail {tail}) =====")
        print("\n".join(data.splitlines()[-tail:]))
