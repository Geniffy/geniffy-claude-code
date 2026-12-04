import pytest

from ledger import total, validate


def entry(kind, amount, memo=""):
    return {"date": "2026-11-02", "kind": kind, "amount": amount, "memo": memo}


def test_total_adds_every_amount():
    assert total([entry("credit", 500), entry("debit", 200)]) == 700


def test_validate_rejects_a_missing_field():
    with pytest.raises(ValueError):
        validate({"date": "2026-11-02", "kind": "credit"})
