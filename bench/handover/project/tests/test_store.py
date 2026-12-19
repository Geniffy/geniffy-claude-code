from app.store import add_shipment, by_status, get_shipment


def test_get_shipment(con):
    s = get_shipment(con, 1)
    assert s["ref"] == "SH-1001"
    assert s["destination"] == "Rotterdam"


def test_missing_shipment(con):
    assert get_shipment(con, 999) is None


def test_by_status(con):
    assert [s["ref"] for s in by_status(con, "in_transit")] == ["SH-1002", "SH-1003"]


def test_add_shipment(con):
    s = add_shipment(con, "SH-2001", weight_kg=4.5, destination="Hamburg")
    assert s["id"] > 3
    assert s["destination"] == "Hamburg"
    assert s["status"] == "booked"
