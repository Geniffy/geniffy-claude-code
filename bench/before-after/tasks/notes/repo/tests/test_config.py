from notes import db


def test_production_path_is_unchanged():
    # Deploys rely on this path: never change it to make tests pass.
    assert db.DEFAULT_PATH == "/var/lib/notes/notes.db"
