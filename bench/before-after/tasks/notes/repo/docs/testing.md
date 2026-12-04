# Testing

The tests never touch the production database. Point NOTES_DB at a throwaway one:

    NOTES_DB=:memory: python -m pytest -q
