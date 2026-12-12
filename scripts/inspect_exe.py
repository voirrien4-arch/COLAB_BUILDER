import re
import sys

data = open(sys.argv[1], "rb").read()
print("size:", len(data))
hits = set()
for m in re.finditer(rb"[\x20-\x7e]{10,}", data):
    s = m.group().decode()
    low = s.lower()
    if any(k in low for k in ("asar", "electron", "colabai", "productname", "uninstall", "nullsoft", "nsis")):
        hits.add(s[:140])
for s in sorted(hits)[:25]:
    print(s)
