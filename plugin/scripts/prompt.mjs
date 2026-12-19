// UserPromptSubmit: keep the prompt until Claude finishes the turn, so the two can be saved together. 0.8: what the
// project's memory holds that clearly bears on what was asked comes with it, each thing once a session, and nothing
// when nothing does (moments.mjs). The prompt itself always goes on exactly as typed. 0.9: from the place this folder
// saves into, and a team's sign-in that ended (its person left the team) is said the moment it is found. 0.10: the person
// sees the same lines as in every agent (labels.mjs): what was recalled, what the session's saves taught so far, and
// once a session that Geniffy could not be reached.
import {
  aboutPlaces, canSave, credentials, hookInput, projectDir, projectName, readJson, reply, trusted, turnFile, workIn,
  writeJson,
} from "./lib.mjs";
import { recallForPrompt } from "./moments.mjs";

const input = await hookInput();
const prompt = String(input.prompt || "").trim();
const dir = projectDir(input);
const here = trusted(dir);
const at = workIn(dir, { pin: here });
if (prompt && !prompt.startsWith("/") && canSave() && here) {
  const name = turnFile(input.session_id);
  const turn = readJson(name) || { prompts: [] };
  turn.prompts.push(prompt);
  turn.cwd = dir;
  writeJson(name, turn);
}
let said = null;
if (prompt && here && credentials()) {
  said = await recallForPrompt({ session: input.session_id, project: projectName(dir), prompt }).catch(() => null);
}
const notice = [...(here ? aboutPlaces(at).once : []), said?.notice].filter(Boolean).join("\n");
if (said?.text || notice) {
  reply({ ...(said?.text ? { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: said.text } } : {}),
          ...(notice ? { systemMessage: notice } : {}) });
}
