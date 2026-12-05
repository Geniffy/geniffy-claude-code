// PostToolUse on Bash, after a command ran with exit code 0. Two things can follow:
//   - Its output reads like a failure: a test run piped through `tail`, or `cmd || true`, hides the exit code, but a
//     traceback, an error line or failed tests are still a failure. Geniffy then hands Claude the fix this project
//     learned for that error, as it does for a command that failed outright (recall.mjs).
//   - It passed: if Geniffy handed Claude skills for a failed command in this session and this is that command (or
//     one the skills name), they helped, and Geniffy counts it on them.
// When nothing was handed out and the output reads fine (nearly always), it is one file read.
import { hookInput, projectName, reply, trusted } from "./lib.mjs";
import { onFailure, onSuccess, readsFailed } from "./skills.mjs";

const input = await hookInput();
if (input.tool_name !== "Bash" || !trusted(input.cwd)) process.exit(0);
const r = input.tool_response ?? {};
const text = typeof r === "string" ? r : [r.stdout, r.stderr].filter((t) => typeof t === "string" && t.trim()).join("\n");
const command = String(input.tool_input?.command ?? "");

if (!r.interrupted && readsFailed(text)) {
  const hand = await onFailure({ session: input.session_id, project: projectName(input.cwd), command, output: text,
                                 call: input.tool_use_id, cwd: input.cwd });
  if (hand) reply({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: hand.text }, systemMessage: hand.notice });
} else {
  await onSuccess({ session: input.session_id, command });
}
