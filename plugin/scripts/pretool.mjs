// PreToolUse, before Claude runs a command or changes a file. It never stops anything and never answers for the
// person: Claude Code's own permission flow goes on exactly as before.
//   a command when an earlier session on this project tried the same one and it did not fix what it was run for,
//             Claude is told so, with why and what worked instead (skills.mjs beforeCommand). A test run or a look
//             around is never warned about.
//   an edit   0.6: when the file was changed by an attempt that did not work, or one of the project's rules names it,
//             Claude is told before it changes it (moments.mjs beforeEdit).
// Each is said once a session, and nearly always this is one small file read and nothing is said.
import { COMMANDS, credentials, hookInput, inFolder, projectDir, projectName, reply, trusted } from "./lib.mjs";
import { beforeEdit, namesFile } from "./moments.mjs";
import { beforeCommand, keptAttempts } from "./skills.mjs";

const EDITS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const input = await hookInput();
const dir = projectDir(input);
const project = projectName(dir);
inFolder(dir);
let said = null;

if (COMMANDS.has(input.tool_name)) {
  const command = String(input.tool_input?.command ?? "");
  // the cheap look first: a project with nothing that failed before (nearly every command) reads one small file
  if (!command.trim() || !keptAttempts(project).length) process.exit(0);
  if (!credentials() || !trusted(dir)) process.exit(0);
  said = await beforeCommand({ session: input.session_id, project, command }).catch(() => null);
} else if (EDITS.has(input.tool_name)) {
  const file = String(input.tool_input?.file_path ?? input.tool_input?.notebook_path ?? "");
  if (!file || !namesFile(project, file, dir).length) process.exit(0);
  if (!credentials() || !trusted(dir)) process.exit(0);
  said = await beforeEdit({ session: input.session_id, project, file, cwd: dir }).catch(() => null);
}
if (said) {
  reply({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: said.text }, systemMessage: said.notice });
}
