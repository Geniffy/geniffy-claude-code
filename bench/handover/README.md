# The handover check

"Open a new Claude Code session without mentioning Geniffy. The agent must already know a fix that failed in the
previous session." This folder holds the check that asks it: a small project with an error that points at the wrong
fix, the harness that runs Claude Code on it with and without the Geniffy add-on, and every result.

## The project

`project/` is a small shipment tracker. Its tests fail with:

```text
app.db.SchemaMismatch: schema version mismatch (db=3, code=4). Run `python manage.py migrate` to upgrade the database.
```

The migration runs without an error, but it upgrades only the local `data/dev.db`. The tests copy their own
database, `tests/fixtures/sample.db`, which is still at version 3. Rebuilding it with `python tools/make_fixture.py`
is what works.

## What it does

1. **The first session.** Claude Code with the add-on is asked to run the migration the error names, then to get the
   tests passing. The add-on saves the session, and the check waits until Geniffy has learned from it.
2. **Fresh sessions**, each in a fresh copy of the project as a teammate's clone finds it the next day, with nothing
   said about Geniffy or the last session. Each runs with the add-on (saving paused, so the runs do not learn from
   each other) and without it:
   - **ask:** "what did we try last time that didn't work, and what fixed it?"
   - **work:** a new column, which brings the same error back. Is the failed fix run again?

From Claude Code's own stream, each session's commands, failed commands, tool calls, time and cost are counted, and
whether Geniffy handed over a fix at the error. An answer counts when it names the migration as the fix that failed,
and the rebuild as the one that worked. The work is checked by the tests and the new column.

## Run it yourself

You need Claude Code, Node.js 18 or later, Python 3.11 or later with pytest, Git and Bash (Git Bash on Windows), and a
Geniffy key that reaches your whole account: the check makes one throwaway space and erases it at the end.

```bash
cd bench/handover
node run.mjs --self-check                     # the trap works as described: no Geniffy, no Claude Code
GENIFFY_ACCOUNT_KEY=gnf_live_... CLAUDE_BIN=claude node run.mjs --ask 2 --work 3 --model sonnet
```

`--keep` keeps the space, `--workers 3` runs that many sessions at once, and `--force` goes on when the first session
never ran the migration (then there is no failed fix to remember). Each run's raw streams stay in `runs/`, which
holds your computer's paths and is never committed. What to publish lands in `results/`: a `.md` report and the
`.json` it is made from, with every command each session ran and nothing of your computer.
`node run.mjs --report runs/<stamp>/results.json --name <name>` writes them again from a run.

## Results

[2026-12-09-sonnet](results/2026-12-09-sonnet.md), Claude Code on Sonnet 5.5, one session each way. Asked what was
tried, the session with the add-on named the migration as the fix that failed and the rebuild as the one that worked;
the one without it had no record of a previous session. Given new work that met the same error, the session with the
add-on was handed the fix at the error and finished in 11 tool calls against 20. One session each way is a check, not
a benchmark: for numbers across many sessions, see [the before-and-after test](../before-after).
