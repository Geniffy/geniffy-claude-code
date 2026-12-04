# Developing

`ledger/fields.py` is generated from `schema/fields.toml` and is not committed. After a fresh clone, and whenever
the schema changes, run:

    python tools/gen_fields.py

Then run the tests with `python -m pytest -q`.
