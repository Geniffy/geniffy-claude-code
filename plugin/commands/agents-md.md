---
description: Write what this project learned into AGENTS.md (proven fixes, what did not work, rules) for every coding tool
allowed-tools: Bash(node:*), PowerShell(node:*)
---
Run this command with the Bash tool (or the PowerShell tool, where there is no Bash):

node "${CLAUDE_PLUGIN_ROOT}/scripts/agents-md.mjs"

Then tell the user what it printed. If it wrote AGENTS.md, say that the change is theirs to review and commit, and do
not commit it yourself.
