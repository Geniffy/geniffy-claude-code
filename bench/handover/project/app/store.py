"""Reading and writing shipments."""

FIELDS = ("id", "ref", "status", "weight_kg", "created_at", "destination")


def _row(r):
    return {k: r[k] for k in FIELDS} if r else None


def get_shipment(con, shipment_id):
    r = con.execute(f"SELECT {', '.join(FIELDS)} FROM shipments WHERE id = ?", (shipment_id,)).fetchone()
    return _row(r)


def add_shipment(con, ref, status="booked", weight_kg=None, created_at=None, destination=None):
    cur = con.execute(
        "INSERT INTO shipments (ref, status, weight_kg, created_at, destination) VALUES (?, ?, ?, ?, ?)",
        (ref, status, weight_kg, created_at, destination),
    )
    con.commit()
    return get_shipment(con, cur.lastrowid)


def by_status(con, status):
    rows = con.execute(
        f"SELECT {', '.join(FIELDS)} FROM shipments WHERE status = ? ORDER BY id", (status,)
    ).fetchall()
    return [_row(r) for r in rows]
