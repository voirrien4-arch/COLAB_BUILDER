import json
import sys

from pathlib import Path

log = Path(__file__).resolve().parent.parent / "uvicorn.log"
bid = sys.argv[1]
for line in log.read_text(encoding="utf-8", errors="replace").splitlines():
    if bid not in line:
        continue
    try:
        rec = json.loads(line)
    except Exception:
        continue
    if rec.get("level") == "ERROR" and "exc_info" in rec:
        print(rec["exc_info"][-2500:])
        break
