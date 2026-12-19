import sqlite3

from .schema import SCHEMA_VERSION


class SchemaMismatch(RuntimeError):
    pass


def connect(path):
    """Open the database at path. Refuses a database whose schema is not the version this code expects."""
    con = sqlite3.connect(str(path))
    con.row_factory = sqlite3.Row
    version = con.execute("PRAGMA user_version").fetchone()[0]
    if version != SCHEMA_VERSION:
        con.close()
        raise SchemaMismatch(
            f"schema version mismatch (db={version}, code={SCHEMA_VERSION}). "
            "Run `python manage.py migrate` to upgrade the database."
        )
    return con
