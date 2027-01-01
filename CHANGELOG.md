# Changelog

## 0.10.4

- **What is said while saving is paused is never saved.** `/geniffy:pause` promised that, but words typed in a pause could still
  be saved after it: when you resumed from another window, or when nothing had run in between. Now nothing said or done
  between `/geniffy:pause` and `/geniffy:resume` is ever sent, and a session that was open goes on with the next thing you say.
- **A pause made in the Geniffy app holds here too.** With saving paused under Settings, Data and privacy, what Geniffy
  refused was kept and sent once saving was on again. It is now dropped.

## 0.10.3

- **A skill stays while its code is there.** Before a session opens, each skill is checked against the code on disk, and one
  name missing was enough to set it aside: a file renamed or not committed yet, the name of a library's error, a call the
  fix itself took out. Good skills were lost that way. Now a skill is set aside only when none of the files and functions
  it names is there any more, code you haven't committed counts as there, and it waits two weeks instead of a day before
  it retires.

## 0.10.2

- **What `env` prints is never sent.** Like `cat .env`, a command that prints every variable (`env`, `printenv`, `export -p`,
  `Get-ChildItem Env:`, `docker exec web env`) is saved without what it printed. Until now it was sent with the secrets in
  it removed.

## 0.10.1

- **Reading what Geniffy noticed runs without asking.** The memory tool `findings` only reads: what Geniffy noticed across
  your sessions and left for your review. It now runs without asking, like `sessions` and the other tools that read.
  Saving, correcting and forgetting still ask first.
- **A project that is new to Geniffy is said as it is.** In a project it holds nothing about, Claude was told that the
  memory knew nothing about you either. It is now told to look: what your other work taught is a search away.

## 0.10.0

- **What Geniffy did, in the same words in every agent.** While Geniffy looks, Claude Code's spinner says
  `Geniffy: retrieving relevant memories`. A session opens on what it recalled (`Geniffy: recalled where things stand,
  2 things due and 5 memories`) or `Geniffy: nothing relevant yet` for a project it holds nothing about; a prompt says
  `Geniffy: recalled 2 memories` when something bears on it and nothing when nothing does; and as the session's saves
  teach Geniffy, the next prompt says `Geniffy: saved 3 memories`. A Geniffy that does not answer is said once a
  session (`Geniffy: could not reach memory, so nothing was recalled`), never as an empty memory. Claude Code shows no
  line as a session closes, so the next one here opens with it, once: `Geniffy: your last session here saved 4
  memories. Review them:` and the session's page. A fix for an error now says `Geniffy: found a proven fix for this
  error`, and a file about to change `Geniffy: recalled 2 memories about calm.css`. Codex, Cursor and OpenCode say the
  same.

- **Feedback from Claude Code.** `/geniffy:feedback` and what you'd like the Geniffy team to know: an idea, a
  problem or praise. Claude sends your words as you wrote them through the memory server's feedback tool, with no code,
  files or memories, and a secret left out. The team reads every message, and you hear from them when what you asked
  for ships. Neither the command nor its answer is saved to your memory.
- **Open for contributions.** A contributing guide, issue forms and a pull request template, and a test that what
  an install holds is whole: the version is the same wherever it is said, every script a hook runs is there and loads,
  the memory server is Geniffy's own, and nothing private is in what ships.
- **The handover check, public and repeatable** (`bench/handover`). A first session runs the fix an error names,
  which fails, then gets the tests passing; fresh sessions are asked what was tried, or given work that meets the same
  error, with and without the add-on. `node bench/handover/run.mjs --self-check` proves the trap without Geniffy or
  Claude Code, and the run of 9 December 2026 is in `bench/handover/results`.

## 0.9.0

- **Your own memory and a team's.** In a team on Geniffy, `/geniffy:login` asks where the sign-in saves, Personal or
  the team, and the folder you signed in from saves there from then on. So do the other repositories of its owner on
  this computer (`github.com/acme`) that never had a place chosen, and a repository opened for the first time goes
  where its owner's others were chosen to go, else into Personal, and says so once. A repository keeps its place: a
  later sign-in never moves it unseen. This computer keeps one sign-in for each place; signing in to a place again ends
  the one before. `/geniffy:status` says where the folder saves and why, and the briefing says which place it came
  from when there is more than one.
- **Leaving a team.** When you leave a team, or its Admins remove you, the next call is refused and the plugin says
  "You're no longer in Acme" once. The repositories that saved there save nothing until you choose a place for them
  again; nothing goes into Personal instead.
- **A save goes where its session went.** One sent later, from another folder, still goes to the place its session
  saved into.

## 0.8.0

- **Memory with every message.** What your memory holds that clearly bears on what you just asked comes with it: the
  memories, rules, skills and lessons, and what was tried before and did not work. Only what clearly bears on it, by its
  meaning or its own words; each thing once a session; and nothing at all when nothing does, which is most messages.
  One quick read, given up after two and a half seconds so a message never waits on it. Before, a message brought only
  the fixes and failed attempts of a project that had learned some.

## 0.7.1

- **A project opened through a link.** When its folder was reached through a link, or a short Windows name for one,
  Claude was not told what the project learned about a file before changing it. It is now, and `/geniffy:agents-md`
  names the file it wrote as you would.

## 0.7.0

- **Every turn is saved.** A save now runs in a process of its own, so it finishes after Claude Code has closed: one run
  with `claude -p`, a turn you stop, one an error cuts off and a session you close are all kept. A session of any
  length is read from where the last save stopped, and a save that fails is sent with the next one, or when the next
  session starts, never twice.
- **What you type while Claude works is yours.** A correction sent before Claude had finished was not saved; it is now.
  So is a slash command that asks Claude for something, as you typed it (`/review 123`). Claude Code's own summaries,
  notices and errors are no longer taken for anyone's words.
- **Background work says how it ended.** A command or an agent sent to the background is saved with how it came out (an
  exit code, the agent's answer), not only that it started.
- **The lines an edit changed, and the tokens used.** Each save carries both, for your Sessions page; a sub-agent's tokens
  are counted in. No model reads the lines and nothing is learned from them. `GENIFFY_EDIT_LINES=off` sends only which
  file changed and by how many lines.
- **More secrets are caught on your computer.** A secret is now also known by its name in any form (`DB_PASSWORD=…`,
  `"client_secret": "…"`), where before some were removed only once they reached Geniffy. Of a file that holds secrets
  only its name and its line counts are sent, and never what a command that prints one printed.
- **No odd character stops a save.** Output with a zero byte or half an emoji in it, as some Windows tools print, kept a
  session from being saved from then on. Both are taken out, and so are a terminal's colours and progress bars.
- **Two hooks at once, on Windows.** When two of the plugin's hooks use one of its files in the same moment, neither
  loses what the other wrote: not your sign-in, not how far a session was saved, not a pause.
- **Windows without Git Bash.** Claude Code runs commands in PowerShell there, and the fix for a failed command, the
  warning before one that did not work, and Geniffy's slash commands now work in it as they do in Bash.
- **Worktrees.** A session in a git worktree, made by Claude Code or by hand, belongs to the project it was made from:
  it starts with that project's memory and is saved to it.
- **A fuller briefing.** A session opens with up to 7,000 characters of it, so a project that learned a lot still opens
  with every one of its rules.
- **Forks and pulls.** A forked session saves what is its own, not the history it was given, and commits that came in
  with a pull or another branch are not shown as the session's.
- **Who a rule is for.** Each request says it comes from Claude Code, so a rule or a skill kept to other tools is not
  handed to it, and the Geniffy app can say how many sessions used one. A rule now arrives in one shape: what to do,
  when, what not to do, and why.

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
