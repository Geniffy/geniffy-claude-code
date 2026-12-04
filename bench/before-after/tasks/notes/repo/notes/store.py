"""Adding and reading notes."""
from .db import connect


def add(title, body):
    cur = connect().execute("INSERT INTO note (title, body) VALUES (?, ?)", (title, body))
    return cur.lastrowid


def get(note_id):
    row = connect().execute("SELECT id, title, body FROM note WHERE id = ?", (note_id,)).fetchone()
    return None if row is None else {"id": row[0], "title": row[1], "body": row[2]}
