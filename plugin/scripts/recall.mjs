// PostToolUseFailure on Bash: the moment a command fails, the skills this project learned for that error (fixes that
// worked in an earlier session, each with its steps and how to check it) are handed to Claude beside the error, so a
// problem solved once is not solved again from zero. Read only and quick. Quiet when there is nothing to hand over:
// no sign-in, no skill that fits, or a Geniffy from before skills.
import {
  credentials, dropHanded, errorSig, handed, hookInput, norm, projectName, reply, sameWork, sayOutcome, scrub, setHanded,
  tool,
} from "./lib.mjs";

const input = await hookInput();
const failed = String(input.error ?? "");
if (!credentials() || input.is_interrupt || input.tool_name !== "Bash" || !failed.trim()) process.exit(0);

const command = String(input.tool_input?.command ?? "").trim();
const sig = errorSig(scrub(failed));
// The same error back for the same work, after skills were handed out for it: they did not help this time.
const before = handed(input.session_id);
if (before && before.sig === sig && sameWork(scrub(command), before)) {
  dropHanded(input.session_id);
  await sayOutcome(before.ids, false);
}
// Most errors say what they are in their first lines, but a Python traceback, pytest and many test runners say it in
// their last: a long output sends its first and last lines and leaves the middle. Secrets are removed before anything
// leaves this computer, as they are for every save.
const lines = failed.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim());
const said = lines.length > 15
  ? `${lines.slice(0, 7).join("\n").slice(0, 1200)}\n...\n${lines.slice(-8).join("\n").slice(-1200)}`
  : lines.join("\n").slice(0, 2500);
const text = scrub(`${said}${command ? `\n$ ${command.slice(0, 500)}` : ""}`);

let found = null;
try {
  found = await tool("skills", { project: projectName(input.cwd), error: text, limit: 2 }, { timeoutMs: 4000 });
} catch {
  process.exit(0);
}
const skills = (Array.isArray(found?.skills) ? found.skills : [])
  .filter((s) => s && typeof s.card === "string" && s.card.trim());
if (!skills.length) process.exit(0);

// kept so what happens next can be said: this command (or one the skills name) passing, or the same error again
setHanded(input.session_id, {
  ids: skills.map((s) => s.id).filter(Number.isInteger), command: norm(scrub(command)), sig,
  commands: [...new Set(skills.flatMap((s) => (s.mentions?.commands || []).map(norm)).filter(Boolean))],
});
const what = skills.length === 1 ? "a proven fix" : `${skills.length} proven fixes`;
reply({
  hookSpecificOutput: {
    hookEventName: "PostToolUseFailure",
    additionalContext:
      `Geniffy: this project has ${what} for an error like this one, learned in an earlier session where it worked. ` +
      "Check that it fits this error before following it, and say so when it does not.\n\n" +
      skills.map((s) => s.card.trim()).join("\n\n"),
  },
  systemMessage: `Geniffy found ${what} for this error.`,
});
