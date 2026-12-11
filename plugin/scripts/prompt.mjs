// UserPromptSubmit: keep the prompt until Claude finishes the turn, so the two can be saved together. 0.6: when what
// was asked bears on a fix this project proved, or on one it tried that did not work, Claude gets it with the prompt,
// once a session (moments.mjs). A project that has learned neither asks Geniffy nothing, so nearly every prompt is
// one small file read, and the prompt itself always goes on exactly as typed.
import {
  canSave, credentials, hookInput, projectDir, projectName, readJson, reply, trusted, turnFile, writeJson,
} from "./lib.mjs";
import { recallForPrompt } from "./moments.mjs";

const input = await hookInput();
const prompt = String(input.prompt || "").trim();
const dir = projectDir(input);
const here = trusted(dir);
if (prompt && !prompt.startsWith("/") && canSave() && here) {
  const name = turnFile(input.session_id);
  const turn = readJson(name) || { prompts: [] };
  turn.prompts.push(prompt);
  turn.cwd = dir;
  writeJson(name, turn);
}
if (prompt && here && credentials()) {
  const said = await recallForPrompt({ session: input.session_id, project: projectName(dir), prompt })
    .catch(() => null);
  if (said) {
    reply({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: said.text },
            systemMessage: said.notice });
  }
}
