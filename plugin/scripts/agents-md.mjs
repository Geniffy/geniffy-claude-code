// /geniffy:agents-md: what this project learned, written into its AGENTS.md, which coding tools read with or without
// a Geniffy plugin (Codex, Cursor, OpenCode, Gemini CLI, Copilot and Claude Code through its own memory file). The
// project's proven fixes with their steps, what was tried and did not work, and its rules, between two marker lines,
// so writing it again replaces the section in place and leaves the rest of the file as it was. Nothing is committed:
// the change is the person's to review and commit, as any change to the repository is.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { credentials, projectDir, projectName, tool, trusted } from "./lib.mjs";
import { real } from "./moments.mjs";
import { repoRoot } from "./skills.mjs";

const START = "<!-- geniffy:start -->";
const END = "<!-- geniffy:end -->";

// the section put into a file's text: in place of the one there, or after what the file says
export function placed(text, section) {
  const body = section.trimEnd();
  const a = text.indexOf(START);
  const b = a === -1 ? -1 : text.indexOf(END, a);
  const next = a !== -1 && b !== -1 ? text.slice(0, a) + body + text.slice(b + END.length)
    : (text.trimEnd() ? `${text.trimEnd()}\n\n` : "") + body;
  return next.endsWith("\n") ? next : `${next}\n`;
}

const count = (md, heading) =>
  ((md.split(heading)[1] || "").split("\n### ")[0].split("\n").filter((l) => l.startsWith("- "))).length;

async function main() {
  const cwd = projectDir();
  if (!credentials()) return "Geniffy is not signed in, so nothing was written: run /geniffy:login first.";
  if (!trusted(cwd)) {
    return "Geniffy memory is off in this folder (Claude Code was never told to trust it), so nothing was written.";
  }
  const project = projectName(cwd);
  let out;
  try {
    out = await tool("skills", { project, format: "agents_md" }, { timeoutMs: 15000 });
  } catch (err) {
    return `Geniffy could not be reached, so nothing was written: ${err.message}`;
  }
  const md = typeof out?.markdown === "string" ? out.markdown : "";
  if (!md.includes(START) || !md.includes(END)) return "This Geniffy has no AGENTS.md section to give yet.";
  const file = path.join(real(repoRoot(cwd) || cwd), "AGENTS.md");
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {}
  const next = placed(text, md);
  const where = path.relative(real(cwd), file);
  if (next === text) return `${where} already says what ${project} learned.`;
  fs.writeFileSync(file, next);
  return `Wrote what ${project} learned into ${where}: ${count(md, "### Fixes that work")} fixes that work, ` +
    `${count(md, "### Tried before and did not work")} that did not, ${count(md, "### Rules")} rules. ` +
    "Review the change and commit it like any other.";
}

// run as the command (node agents-md.mjs), not when a test imports placed()
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  console.log(await main());
}
