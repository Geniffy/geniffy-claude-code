"""Ledger calculations. Every entry is a dict with the keys listed in FIELDS."""
from .fields import FIELDS


def validate(entry):
    """Raise ValueError when an entry is missing one of the ledger's fields."""
    missing = [name for name in FIELDS if name not in entry]
    if missing:
        raise ValueError(f"entry is missing {', '.join(missing)}")
    if entry["kind"] not in ("credit", "debit"):
        raise ValueError(f"unknown kind {entry['kind']!r}")
    return entry


def total(entries):
    """The sum of every amount, credits and debits alike."""
    return sum(validate(e)["amount"] for e in entries)
