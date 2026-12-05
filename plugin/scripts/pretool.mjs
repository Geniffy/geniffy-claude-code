// PreToolUse on Bash, before a command runs: when an earlier session on this project tried the same command and it did
// not fix what it was run for, Claude is told so, with why and what worked instead, before it runs it again. It never
// stops the command and never answers for the person: Claude Code's own permission flow goes on exactly as before.
// Nearly always this is one file read and nothing is said (skills.mjs beforeCommand); a test run or a look around is
// never warned about, and each attempt is warned about once a session.
import { credentials, hookInput, projectName, reply, trusted } from "./lib.mjs";
import { beforeCommand, keptAttempts } from "./skills.mjs";

const input = await hookInput();
const command = String(input.tool_input?.command ?? "");
const project = projectName(input.cwd);
// the cheap look first: a project with nothing that failed before (nearly every command) reads one small file and stops
if (input.tool_name !== "Bash" || !command.trim() || !keptAttempts(project).length) process.exit(0);
if (!credentials() || !trusted(input.cwd)) process.exit(0);

const warn = await beforeCommand({ session: input.session_id, project, command }).catch(() => null);
if (warn) {
  reply({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: warn.text }, systemMessage: warn.notice });
}
