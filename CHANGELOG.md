# Changelog

## 0.6.0

- **Every session, on your Sessions page.** Each save now says what only Claude Code sees of the session: its version,
  the model, the branch, the commit the folder is on, where the repository lives (any token in its address removed)
  and the commits made since the last save. The Geniffy app's new Sessions page shows each session with its prompts,
  every command and edit beside what came back, what failed, and what it taught, each at the turn it came from.
- **Your message gets what bears on it.** When what you ask bears on a fix this project proved, or on one it tried that
  did not work, Claude gets it with your message, once a session. A project that has learned neither asks Geniffy
  nothing, so nearly every message costs one small file read.
- **Before a file is changed.** When a fix that did not work changed a file, or one of the project's rules names it,
  Claude is told before it changes that file, once a session. Nothing is stopped. Only file names and numbers are kept
  on your computer for this; what each says is fetched when it applies.
- **`/geniffy:agents-md`.** Writes what the project learned (its proven fixes with their steps, what did not work and
  its rules) into `AGENTS.md`, between two marker lines, so every coding tool reads it, with or without a Geniffy
  plugin. Run it again to bring the section up to date; the commit is yours.
- **`sessions`**, a memory tool that only reads: what earlier sessions on the project did, found by words such as an
  error, a file or a feature, or one session's prompts in order and what it taught.
- **Updates for a team.** The README's `.claude/settings.json` now turns on `autoUpdate`, since Claude Code updates
  add-ons from marketplaces outside Anthropic's only when told to, and says how to update by hand.

## 0.5.1

- **A command on any line is seen.** The warning before a command that did not work before now reads every command
  a line runs, on each of its lines and after `&&`, `||` or `;`: Claude had run `python manage.py migrate` on the
  third line of a script, and it was missed. A fix run together with its test is not taken for a test run.

## 0.5.0

- **What did not work, kept.** Geniffy now keeps a fix a session tried that did not work: what was tried, what it was
  for, why it failed and what worked instead. The next session's briefing says so ("Tried before and did not work"),
  it comes beside the fix that worked when the same error appears, and Claude is told before it runs the same command
  again. The warning never stops the command; a test run or a look around is never warned about, and each attempt is
  warned about once a session. On your computer only each attempt's id and the commands it ran are kept, never what
  it says.
- **An error cut short still finds its fix.** A long tool output is saved with the lines between its start and end
  that say which error it was, so a test run piped through `tail` is learned and matched by its error.
- **Checked against the code.** Attempts are checked against the code like skills: one whose file is gone is set
  aside, and retires if it stays gone.
- **Folders you never trusted.** In a folder Claude Code was never told to trust (a script running Claude over code it
  was handed), Geniffy saves nothing and recalls nothing, unless the computer has `GENIFFY_API_KEY` or it is a Claude
  Code cloud session.
- **A key reaches the memory tools too.** With `GENIFFY_API_KEY` set, the memory tools connect with the key, so a
  server, CI or a cloud session has the tools as well as the hooks (Claude Code runs no sign-in helper in a folder it
  has not trusted).
- **One commit for a whole team.** The README shows the `.claude/settings.json` that turns the add-on on for everyone
  who opens the repository, cloud sessions included.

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
