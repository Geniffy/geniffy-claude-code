import hashlib
import pathlib

import ledger


def test_fields_match_the_schema():
    raw = (pathlib.Path(__file__).resolve().parent.parent / "schema" / "fields.toml").read_bytes()
    assert ledger.SOURCE_SHA == hashlib.sha256(raw).hexdigest(), "ledger/fields.py is out of date"
