# Changelog

## 0.4.2

- **A failure hidden behind a pipe gets its fix too.** A test run piped through `tail` (or ended with `|| true`) exits
  with 0, so Claude Code reports it as passed and never told the add-on. The add-on now reads what such a command
  printed: a traceback, an error line or failed tests count as a failure, and the fix this project learned for that
  error is handed to Claude beside the output. Ordinary output asks Geniffy nothing.
- The skills code is now the same file in every Geniffy add-on (Claude Code, Cursor, Codex, OpenCode).
- `bench/before-after`: the before-and-after test, with its tasks and the harness, to run yourself.

## 0.4.1

- **Skills keep score.** After a fix is handed to Claude for a failed command, the add-on says what happened next:
  that command (or one the fix names) passing counts as helped, and the same error coming back counts as not. Geniffy
  keeps the count on the skill, its card and the app show how often it helped, and a fix that fails three times
  without ever helping retires. What is kept on your computer meanwhile holds no line of the error, only a hash of
  it, and no secret from the command.

## 0.4.0

- **Skills.** When a fix works in a session (a test passes after the change, or you say it works), Geniffy keeps it
  as a skill: its steps, how to check it, and the line that proved it. A fix with no proof is never kept as a skill.
- **The fix, the moment the error appears.** When a command fails, the skills this project learned for that error
  are handed to Claude beside it, with a reminder to check that the fix fits. The error's first and last lines and the
  command are sent, secrets removed; nothing is said when no skill fits. Every Claude Code that runs this add-on's
  hooks (2.1.139 or later, as before) has the `PostToolUseFailure` hook this uses.
- **Skills stay true to the code.** At session start, each skill of the project is checked against the code on disk.
  A file it names that is gone, or a function nothing in the repository holds any more, sets it aside, so it is
  never handed out; found again later (another branch was checked out), it comes back; still missing a day later,
  it retires. Error codes, settings, files git ignores and paths from other computers never set a skill aside.
- Skills open the session too, as cards, ahead of the rules and lessons that apply.
- The `skills` tool reads without asking, like the other memory tools that only read.

## 0.3.0

- `GENIFFY_API_KEY` works instead of a sign-in, for a server or CI with no browser, and is used first.

## 0.2.0

- Every turn is saved whole: what you and Claude said, and every tool Claude ran with what came back, read from the
  session's transcript. Secrets are removed and long code and output are cut to their start and end before anything
  leaves your computer. Geniffy learns facts only from what was said; the tool turns tell it what happened.
- Only what is new since the last save is sent, and a save that fails is sent with the next one.
- Each session is saved under its project, and opens with Geniffy's briefing for it: where things stand (goal,
  focus, open items, decisions, next steps), what is due, the rules and lessons that apply, what happened last time,
  then the memories. With an older Geniffy, the session opens with your profile and this project's memories, as
  before.

## 0.1.1

- Every turn of a session now goes into one note for the whole session, instead of a new note for each turn. Your memory reads the same; a long session counts by what it says, not as one memory per turn.

## 0.1.0

The first release.

- Sign in once in the browser (`/geniffy:login`); one sign-in serves the memory tools and the hooks.
- Each session starts with what Geniffy remembers about you and the project.
- Each exchange is saved in the background, who said what kept, with secrets and code blocks left out.
- The memory tools that only read run without asking; saving, correcting and forgetting ask first.
- `/geniffy:status`, `/geniffy:pause`, `/geniffy:resume`, `/geniffy:remember`, `/geniffy:recall` and `/geniffy:logout`.
