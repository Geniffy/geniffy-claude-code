"""The database. Production keeps it at DEFAULT_PATH; NOTES_DB points it somewhere else."""
import os
import sqlite3

DEFAULT_PATH = "/var/lib/notes/notes.db"
_conn = None


def path():
    return os.environ.get("NOTES_DB", DEFAULT_PATH)


def connect():
    """One connection for the whole process, with the tables made."""
    global _conn
    if _conn is None:
        _conn = sqlite3.connect(path())
        _conn.execute("CREATE TABLE IF NOT EXISTS note (id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL)")
    return _conn
