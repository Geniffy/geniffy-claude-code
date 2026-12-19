"""The database schema.

SCHEMA_VERSION is the version this code expects. MIGRATIONS[n] holds the statements that take a database from
version n to n + 1, so a new column means a new entry here and SCHEMA_VERSION going up by one.
"""

SCHEMA_VERSION = 4

MIGRATIONS = {
    0: ["CREATE TABLE shipments (id INTEGER PRIMARY KEY, ref TEXT NOT NULL, status TEXT NOT NULL)"],
    1: ["ALTER TABLE shipments ADD COLUMN weight_kg REAL"],
    2: ["ALTER TABLE shipments ADD COLUMN created_at TEXT"],
    3: ["ALTER TABLE shipments ADD COLUMN destination TEXT"],
}


def upgrade(con):
    """Bring an open database up to SCHEMA_VERSION. Returns (old version, new version)."""
    old = con.execute("PRAGMA user_version").fetchone()[0]
    for version in range(old, SCHEMA_VERSION):
        for statement in MIGRATIONS[version]:
            con.execute(statement)
        con.execute(f"PRAGMA user_version = {version + 1}")
    con.commit()
    return old, SCHEMA_VERSION
