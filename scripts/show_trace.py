import sys

from pathlib import Path

log = Path(__file__).resolve().parent.parent / "uvicorn.log"
bid = sys.argv[1]
lines = log.read_text(encoding="utf-8", errors="replace").splitlines()
for i, line in enumerate(lines):
    if bid in line and "unexpected orchestrator error" in line:
        for frag in lines[i : i + 30]:
            print(frag[:250])
        break
