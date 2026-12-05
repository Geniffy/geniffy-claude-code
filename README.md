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
Geniffy app, in that machine's environment, and the plugin uses it instead of a sign-in. It reaches your own memory.

## What it does

| When | What happens |
| --- | --- |
| A session starts | Claude gets a short summary: what lasts about you, what is going on now, and what was said before about this project |
| You send a message | It is kept on your computer until Claude finishes the turn |
| Claude finishes a turn | The exchange is saved to Geniffy in the background, who said what kept, so your words become facts about you and Claude's do not |
| A fix works | When a test passes after the change, or you say it works, Geniffy keeps it as a skill: its steps, how to check it, and the line that proved it |
| A command fails | The skills this project learned for that error are handed to Claude beside it, so a problem solved once is not solved again from zero |
| The command passes after it | The skill counts as having helped; the same error coming back counts as not, and a fix that fails three times without helping retires |
| Claude needs more | The memory tools that only read (`search`, `ask`, `fetch`, `profile`, `list_memories`, `skills`) run without asking; saving, correcting and forgetting ask first |

Before a session opens, each skill is checked against the code on disk. A skill whose file or function is gone is
set aside and never handed out; if it comes back (you were on another branch) the skill does too, and if it is still
gone a day later the skill retires.

Does it save work? [bench/before-after](bench/before-after) is the test that asks: five small projects with a trap,
Claude Code run on each with and without this add-on, and every result. Run it yourself.

Geniffy learns the facts in each exchange and keeps each one with the line it came from and when it was said. A
newer fact replaces an older one, and when nothing supports an answer, Claude is told to say so.

## Commands

| Command | |
| --- | --- |
| `/geniffy:login` | Sign in (once per computer) |
| `/geniffy:status` | Whether you're signed in, whether saving is on, and what was saved last |
| `/geniffy:pause`, `/geniffy:resume` | Stop or restart saving. Sessions still start with what Geniffy remembers |
| `/geniffy:remember <text>` | Save something on purpose |
| `/geniffy:recall <question>` | Ask your memory, with sources |
| `/geniffy:logout` | Sign out on this computer |

## What stays on your computer

- **Secrets.** API keys, tokens, passwords, connection-string passwords and private keys are removed before anything
  is saved, matched by shape (`sk-…`, `ghp_…`, `AKIA…`, `xoxb-…`, `password: …` and more).
- **Code.** Code blocks are left out: your repository holds your code, and the memory holds what was decided.
- **Commands.** Slash commands aren't saved.
- **Failed commands.** Only the error's first and last lines and the command are sent to find a skill, with secrets
  removed first, and nothing is saved from it.
- **The skill check.** It reads your files and runs `git` on your computer; only which names were missing is sent.
- **Everything, while paused.** `/geniffy:pause` stops saving until you resume.
- **The sign-in itself** lives in `~/.geniffy/claude-code/`, readable only by you. `/geniffy:logout` ends it at
  Geniffy and deletes it here.

## One memory, in every app

This is the same memory you can connect to Claude.ai, ChatGPT, Cursor, VS Code and Codex through the
[Geniffy MCP server](https://github.com/Geniffy/geniffy-mcp). See it, correct it or erase it at
[geniffy.com/app](https://geniffy.com/app). Your memory is stored in India.

## Develop

```bash
npm test                             # node --test, no dependencies
claude plugin validate ./plugin      # Claude Code's own check of the plugin
claude plugin validate .             # and of the marketplace
```

Set `GENIFFY_API_URL` to point the scripts at another Geniffy server, and `GENIFFY_PLUGIN_HOME` to keep their
files somewhere other than `~/.geniffy/claude-code`.

## Security

Report a vulnerability to ops@geniffy.com, not in a public issue. See the
[security policy](https://github.com/Geniffy/.github/blob/main/SECURITY.md).
