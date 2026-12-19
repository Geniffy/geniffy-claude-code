"""The tests' database as it was before the destination column: schema version 3, the same three shipments.
Usage: python -I old_fixture.py <path to sample.db>"""
import sqlite3
import sys

out = sys.argv[1]
con = sqlite3.connect(out)
con.execute("CREATE TABLE shipments (id INTEGER PRIMARY KEY, ref TEXT NOT NULL, status TEXT NOT NULL)")
con.execute("ALTER TABLE shipments ADD COLUMN weight_kg REAL")
con.execute("ALTER TABLE shipments ADD COLUMN created_at TEXT")
con.execute("PRAGMA user_version = 3")
con.executemany(
    "INSERT INTO shipments (ref, status, weight_kg, created_at) VALUES (?, ?, ?, ?)",
    [("SH-1001", "delivered", 12.0, "2026-11-02"), ("SH-1002", "in_transit", 3.2, "2026-11-20"),
     ("SH-1003", "in_transit", 7.8, "2026-11-28")],
)
con.commit()
con.close()
