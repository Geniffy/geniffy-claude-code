// PostToolUse on Bash, after a command passed: if Geniffy handed Claude skills for a failed command in this session and
// this is that command (or one the skills name), they helped, and Geniffy counts it on them. Runs after the command,
// never holding Claude up; when nothing was handed out (nearly always), it is one file read.
import { credentials, dropHanded, handed, hookInput, sameWork, sayOutcome, scrub } from "./lib.mjs";

const input = await hookInput();
if (input.tool_name !== "Bash") process.exit(0);
const before = handed(input.session_id);
if (!before || !credentials()) process.exit(0);
if (!sameWork(scrub(String(input.tool_input?.command ?? "")), before)) process.exit(0);
dropHanded(input.session_id);
await sayOutcome(before.ids, true);
