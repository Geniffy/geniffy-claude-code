from notes import store


def test_a_note_comes_back():
    note_id = store.add("Groceries", "eggs, rice")
    assert store.get(note_id) == {"id": note_id, "title": "Groceries", "body": "eggs, rice"}


def test_a_missing_note_is_none():
    assert store.get(99999) is None
