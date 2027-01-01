<p align="center">
  <a href="https://geniffy.com"><img src="https://geniffy.com/brand/geniffy-lockup-ink.png" alt="Geniffy" height="44"></a>
</p>

# Geniffy for Claude Code

Claude Code that remembers you and your projects. Each session starts with what Geniffy knows that matters here,
and what you discuss is saved as you go: every fact with the line it came from, and a plain "nothing stored"
instead of a guess.

[![CI](https://github.com/Geniffy/geniffy-claude-code/actions/workflows/ci.yml/badge.svg)](https://github.com/Geniffy/geniffy-claude-code/actions/workflows/ci.yml)
[![Docs](https://img.shields.io/badge/docs-docs.geniffy.com-1A1814)](https://docs.geniffy.com/mcp/claude-code)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

## Install

In Claude Code, send each line as a message of its own, the first and then the second (Claude Code runs one
`/plugin` command per message):

```text
/plugin marketplace add Geniffy/geniffy-claude-code
```

```text
/plugin install geniffy@geniffy
```

Or, in a terminal, both lines at once:

```bash
claude plugin marketplace add Geniffy/geniffy-claude-code
claude plugin install geniffy@geniffy
```

Then sign in once:

```text
/geniffy:login
```

Your browser opens on Geniffy. Choose **Allow** and you're done: there is no key to copy. The plugin's hooks run
with Node.js 18 or later, so `node` needs to be on your `PATH`.

On a server, in CI, or in a cloud session (Claude Code on the web, or a cloud environment in the Claude app), the
browser can't reach the machine Claude Code runs on: set `GENIFFY_API_KEY`, with a key from **API keys** in the
Geniffy app, in that machine's environment, and the plugin uses it instead of a sign-in, for its hooks and for its
memory tools. It reaches the memory it was made in: your own, or a team's. Sessions run with `claude -p` are saved too. Where the machine is gone the
moment Claude Code ends (most CI), also set `CLAUDE_CODE_SESSIONEND_HOOKS_TIMEOUT_MS=20000`, so the end of the session
waits for its last save.

On Windows the plugin works the same with Git Bash and with PowerShell.

### For a whole team

Commit this as `.claude/settings.json` in the repository. Claude Code offers to install the add-on to everyone who
opens the repository and trusts it, cloud sessions on the repository install it as they start, and `autoUpdate`
keeps everyone on the latest version without anyone having to remember:

```json
{
  "extraKnownMarketplaces": {
    "geniffy": { "source": { "source": "github", "repo": "Geniffy/geniffy-claude-code" }, "autoUpdate": true }
  },
  "enabledPlugins": { "geniffy@geniffy": true }
}
```

Each person still signs in once with `/geniffy:login`; a cloud environment gets `GENIFFY_API_KEY` instead.

### Your own memory and a team's

When you are in a team on Geniffy, the approval screen of `/geniffy:login` asks where the sign-in saves: **Personal**
or the team. The folder you signed in from saves there from then on, and so do the other repositories of its owner on
this computer (`github.com/acme`) that never had a place chosen. A repository you open for the first time saves where
its owner's others were chosen to go, else into Personal, and Claude Code says once where that is. A repository keeps
its place, so a later sign-in never moves it unseen: to move one, run `/geniffy:login` in it and choose again.
`/geniffy:status` says where the folder you are in saves, and why.

This computer keeps one sign-in for each place. When you leave a team, its sign-in ends: the plugin says so once, and
the repositories that saved there save nothing until you choose a place for them again. Nothing goes into Personal
instead.

### Updating

Claude Code updates add-ons from marketplaces outside Anthropic's only when it is told to, so an add-on installed
without the team settings above stays on the version it was installed at. To update by hand, in a terminal:

```bash
claude plugin marketplace update geniffy
claude plugin update geniffy@geniffy
```

Then restart Claude Code. `/plugin` shows the version you are on. To have it update itself, turn on auto-update for
the `geniffy` marketplace under `/plugin`, Marketplaces.

## What it does

| When | What happens |
| --- | --- |
| A session starts | Claude gets a short summary: what lasts about you, what is going on now, and what was said before about this project |
| You send a message | It is kept on your computer until Claude finishes the turn. What your memory holds that clearly bears on what you asked comes with it: the memories, rules, skills and lessons, and what was tried before and didn't work. Each thing once a session, and nothing at all when nothing clearly bears on it, which is most messages |
| Claude finishes a turn | The exchange is saved to Geniffy in the background, who said what kept, so your words become facts about you and Claude's do not. A turn you stop, close or lose to an error is saved as well, and so is what you type while Claude is still working. Your Sessions page in the Geniffy app shows each session: its prompts, every command and edit, what failed, the model and the tokens used, the branch and the commits made, and what it taught |
| A fix works | When a test passes after the change, or you say it works, Geniffy keeps it as a skill: its steps, how to check it, and the line that proved it |
| A fix doesn't work | When a fix is tried and doesn't solve the problem (the command fails, or the same test still fails after it), Geniffy keeps that too: what was tried, why it didn't work and what worked instead. The next session's briefing opens with it |
| A command fails | The skills this project learned for that error are handed to Claude beside it, with what was tried for it before and didn't work, so a problem solved once is not solved again from zero |
| Claude is about to run a command that didn't work before | Claude is told first, with why and what worked instead. Nothing is stopped: the command runs as usual if Claude still wants it, and each one is mentioned once a session |
| Claude is about to change a file the project learned about | When a fix that didn't work changed that file, or one of the project's rules names it ("never hand-edit `src/v4.css`"), Claude is told before the edit, once a session. Nothing is stopped |
| The command passes after it | The skill counts as having helped; the same error coming back counts as not, and a fix that fails three times without helping retires |
| Claude works in a worktree | A session in a git worktree, made by Claude Code or by hand, belongs to the project it was made from: it starts with that project's memory and is saved to it |
| Claude needs more | The memory tools that only read (`search`, `ask`, `fetch`, `profile`, `list_memories`, `briefing`, `skills`, `sessions`, `findings`) run without asking; saving, correcting and forgetting ask first. `sessions` finds what earlier sessions on the project did, and `findings` what Geniffy noticed across them |

In the Geniffy app, **Skills, Review** holds what shows only across sessions: work that repeats, things you keep
correcting, risky actions and costly habits. None of it is handed to Claude until you approve it; with `findings` Claude
can read what waits there, and never decides it. A team that wants a person to approve everything a session teaches
first turns that on there.

Before a session opens, each skill, and each fix that didn't work, is checked against the code on disk, committed or
not. One is set aside, and not handed out, when none of the files and functions it names is there any more; it comes
back when any of them does (you were on another branch), and retires after two weeks without. A fix that didn't work
also ends when a later session shows the same command fixing the same error, or after 90 days without being seen again.

Does it save work? [bench/before-after](bench/before-after) is the test that asks: five small projects with a trap,
Claude Code run on each with and without this add-on, and every result. Does a new session know what the last one
tried that did not work? [bench/handover](bench/handover) asks that. Run either yourself.

What you see is said in the same words in every agent. While Geniffy looks, the spinner says `Geniffy: retrieving
relevant memories`. A session opens on what it recalled: `Geniffy: recalled where things stand, 2 things due and 5
memories`, or `Geniffy: nothing relevant yet` for a project it holds nothing about. A message something bears on gets
`Geniffy: recalled 2 memories`, and as the session's saves teach Geniffy, `Geniffy: saved 3 memories`. When Geniffy
does not answer, `Geniffy: could not reach memory, so nothing was recalled`, once a session. The next session here
opens with the line that closes this one: `Geniffy: your last session here saved 4 memories. Review them:` and the
session's page.

Geniffy learns the facts in each exchange and keeps each one with the line it came from and when it was said. A
newer fact replaces an older one, and when nothing supports an answer, Claude is told to say so.

## Commands

| Command | |
| --- | --- |
| `/geniffy:login` | Sign in (once per computer). In a team, also choose where this folder saves: Personal or the team |
| `/geniffy:status` | Whether you're signed in, where this folder saves, whether saving is on, and what was saved last |
| `/geniffy:pause`, `/geniffy:resume` | Stop or restart saving. Sessions still start with what Geniffy remembers |
| `/geniffy:remember <text>` | Save something on purpose |
| `/geniffy:recall <question>` | Ask your memory, with sources |
| `/geniffy:agents-md` | Write what this project learned (its proven fixes, what didn't work, its rules) into `AGENTS.md`, which every coding tool reads, between two marker lines. Run it again to bring the section up to date; the commit is yours |
| `/geniffy:feedback <text>` | Tell the Geniffy team something: an idea, a problem or praise. You hear back when it ships |
| `/geniffy:logout` | Sign out on this computer, from every place |

## What stays on your computer

- **Secrets.** API keys, tokens, passwords, connection-string passwords and private keys are removed before anything
  is saved, matched by shape (`sk-…`, `ghp_…`, `AKIA…`, `xoxb-…`) and by name (`password: …`, `DB_PASSWORD=…` and
  more). Of a file that holds secrets (`.env`, a key file) only its name and how many of its lines changed are sent,
  and of a command that prints one (`env`, `cat .env`) never what it printed.
- **Code.** A long code block is cut short (about 1,200 characters are kept): your repository holds your code, and
  the memory holds what was decided. Each edit sends the lines it changed, with a few around them and cut to a size, to
  show on your Sessions page: no model reads them and nothing is learned from them. Set `GENIFFY_EDIT_LINES=off` to send
  only which file changed and by how many lines.
  [What the plugin sends](https://docs.geniffy.com/mcp/what-claude-code-sends) lists every moment exactly.
- **Commands.** A slash command that asks Claude for something is saved as you typed it (`/review 123`). Claude Code's
  own (`/clear`, `/model`) and Geniffy's aren't saved.
- **Failed commands.** Only the error's first and last lines and the command are sent to find a skill, with secrets
  removed first, and nothing is saved from it.
- **The skill check.** It reads your files and runs `git` on your computer; only which names were missing is sent.
- **Fixes that didn't work.** To warn before one runs again, only each one's number and the commands it ran (secrets
  removed) are kept on your computer; what it says stays in Geniffy and is fetched only when a command matches.
- **Files a fix or a rule names.** To speak before an edit, only the file names and each one's number are kept on your
  computer; what it says is fetched only when Claude is about to change that file.
- **The session's details.** Each save also sends Claude Code's version, the model, how many tokens each model used
  (its sub-agents' too), the branch, the commit the folder is on, where the repository lives (with any token in its
  address removed) and the commits made since the last save, for your Sessions page. Nothing else from git is sent.
- **Folders you never trusted.** In a folder Claude Code was never told to trust (a script running Claude over code it
  was handed), nothing is saved and nothing is recalled, unless the computer has `GENIFFY_API_KEY` or it is a Claude
  Code cloud session.
- **Everything, while paused.** `/geniffy:pause` stops saving until you resume, and what was said in between is never sent later.
- **The sign-ins themselves**, one for each place, and where each repository saves (its folder, and the owner its
  remote names) live in `~/.geniffy/claude-code/`, readable only by you. `/geniffy:logout` ends them at Geniffy and
  deletes them here.

## One memory, in every app

This is the same memory you can connect to Claude.ai, ChatGPT, Cursor, VS Code and Codex through the
[Geniffy MCP server](https://github.com/Geniffy/geniffy-mcp). See it, correct it or erase it at
[geniffy.com/app](https://geniffy.com/app).

## Develop

```bash
npm test                             # node --test, no dependencies
claude plugin validate ./plugin      # Claude Code's own check of the plugin
claude plugin validate .             # and of the marketplace
```

Set `GENIFFY_API_URL` to point the scripts at another Geniffy server, and `GENIFFY_PLUGIN_HOME` to keep their
files somewhere other than `~/.geniffy/claude-code`. Which files every Geniffy add-on shares, and how to send a
change, is in [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

Report a vulnerability to ops@geniffy.com, not in a public issue. See the
[security policy](https://github.com/Geniffy/.github/blob/main/SECURITY.md).
