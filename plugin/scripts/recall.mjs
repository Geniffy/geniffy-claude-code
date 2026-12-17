// PostToolUseFailure on a command: the moment a command fails, the skills this project learned for that error (fixes that
// worked in an earlier session, each with its steps and how to check it) are handed to Claude beside the error, so a
// problem solved once is not solved again from zero. Read only and quick. Quiet when there is nothing to hand over:
// no sign-in, no skill that fits, or a Geniffy from before skills. The matching, and what is kept on this computer
// meanwhile (a hash of the error, never its lines), is in skills.mjs, the same in every Geniffy plugin.
import { COMMANDS, credentials, hookInput, inFolder, projectDir, projectName, reply, trusted } from "./lib.mjs";
import { onFailure } from "./skills.mjs";

const input = await hookInput();
const failed = String(input.error ?? "");
const dir = projectDir(input);
inFolder(dir);
if (!credentials() || input.is_interrupt || !COMMANDS.has(input.tool_name) || !failed.trim() || !trusted(dir)) process.exit(0);

const hand = await onFailure({
  session: input.session_id, project: projectName(dir), command: input.tool_input?.command, output: failed,
  call: input.tool_use_id, cwd: dir,
});
if (hand) {
  reply({ hookSpecificOutput: { hookEventName: "PostToolUseFailure", additionalContext: hand.text }, systemMessage: hand.notice });
}
