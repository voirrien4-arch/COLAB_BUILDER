import sqlite3
from pathlib import Path

db = Path(__file__).resolve().parent.parent / "builder.db"
con = sqlite3.connect(db)
con.row_factory = sqlite3.Row
rows = con.execute(
    "SELECT build_id, status, error_code, updated_at FROM builds "
    "WHERE status NOT IN ('completed','failed','cancelled') ORDER BY created_at"
).fetchall()
for row in rows:
    print(dict(row))
print("total active:", len(rows))
