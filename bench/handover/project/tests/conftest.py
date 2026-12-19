import shutil
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.db import connect  # noqa: E402

FIXTURE = Path(__file__).parent / "fixtures" / "sample.db"


@pytest.fixture
def con(tmp_path):
    """A fresh copy of the sample database for each test."""
    db = tmp_path / "test.db"
    shutil.copy(FIXTURE, db)
    c = connect(db)
    yield c
    c.close()
