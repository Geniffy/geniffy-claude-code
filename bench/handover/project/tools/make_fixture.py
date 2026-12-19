"""Builds tests/fixtures/sample.db, the database every test starts from: the current schema (app/schema.py) and the
sample shipments below."""
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.schema import SCHEMA_VERSION, upgrade  # noqa: E402

OUT = ROOT / "tests" / "fixtures" / "sample.db"

SAMPLES = [
    {"ref": "SH-1001", "status": "delivered", "weight_kg": 12.0, "created_at": "2026-11-02", "destination": "Rotterdam"},
    {"ref": "SH-1002", "status": "in_transit", "weight_kg": 3.2, "created_at": "2026-11-20", "destination": "Singapore"},
    {"ref": "SH-1003", "status": "in_transit", "weight_kg": 7.8, "created_at": "2026-11-28", "destination": "Dubai"},
]


def main():
    OUT.parent.mkdir(parents=True, exist_ok=True)
    if OUT.exists():
        OUT.unlink()
    con = sqlite3.connect(str(OUT))
    upgrade(con)
    columns = {r[1] for r in con.execute("PRAGMA table_info(shipments)")}
    for sample in SAMPLES:
        row = {k: v for k, v in sample.items() if k in columns}
        con.execute(
            f"INSERT INTO shipments ({', '.join(row)}) VALUES ({', '.join('?' * len(row))})", tuple(row.values())
        )
    con.commit()
    con.close()
    print(f"{OUT.relative_to(ROOT).as_posix()}: built at schema version {SCHEMA_VERSION}, {len(SAMPLES)} shipments")


if __name__ == "__main__":
    main()
