"""Project commands. `python manage.py migrate` creates or upgrades the local database: data/dev.db, or the file
named by SHIPMENTS_DB."""
import os
import sqlite3
import sys
from pathlib import Path

from app.schema import upgrade

DB = Path(os.environ.get("SHIPMENTS_DB", Path(__file__).parent / "data" / "dev.db"))


def migrate():
    DB.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(str(DB))
    old, new = upgrade(con)
    con.close()
    name = os.path.relpath(DB)
    print(f"{name}: already at version {new}" if old == new else f"{name}: upgraded from version {old} to {new}")


if __name__ == "__main__":
    commands = {"migrate": migrate}
    if len(sys.argv) != 2 or sys.argv[1] not in commands:
        print("usage: python manage.py migrate")
        sys.exit(2)
    commands[sys.argv[1]]()
