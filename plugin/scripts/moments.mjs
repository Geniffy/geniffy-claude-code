// Two more moments Geniffy speaks at, beside the start of a session, a failed command and the command about to run again.
// The same file in the Claude Code and Codex add-ons, whose hooks can do both:
//
//   a prompt     when what the person just asked bears on a fix this project proved, or on one it tried that did not
//                work, the agent gets it with the prompt, once a session. Nothing is asked of Geniffy in a project that
//                has learned no fix and no attempt yet, so nearly every prompt costs one small file read.
//   an edit      before the agent changes a file that an attempt that did not work changed, or that one of the
//                project's rules names, it is told, once a session. Nothing is ever stopped.
//
// What makes both cheap is what the start of a session keeps on this computer (keepKnown): how many skills, attempts
// and rules the project has, and the files the attempts and rules name, by id. Never what any of them says: that is
// asked for only when one applies.
import fs from "node:fs";
import path from "node:path";
import { asking, credentials, readJson, scrub, tool, writeJson } from "./lib.mjs";
import { repoRoot } from "./skills.mjs";

export const KNOWN_FOR_MS = 14 * 24 * 3600_000;
const safe = (s) => String(s || "none").replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 80);
const knownName = (project) => path.join("known", `${safe(project)}.json`);
const recalledName = (session) => path.join("recalled", `${safe(session)}.json`);
// a word that is a domain, not a file ("api.geniffy.com"), and the shorthands a sentence uses ("e.g.")
const NOT_FILES = /\.(com|org|net|io|dev|ai|app|co|in|uk|us|eu|sh)$|^(e\.g|i\.e|etc|vs)$/i;

// the files a rule or a lesson names in its own words: "Never hand-edit src/v4.css" names src/v4.css
export function filesNamed(text) {
  const out = [];
  for (const m of String(text || "").matchAll(/[\w./-]*[A-Za-z_][\w-]*\.[A-Za-z][A-Za-z0-9]{0,7}\b/g)) {
    const f = m[0].replace(/^\.\//, "").replace(/\.+$/, "");
    if (f.length < 4 || NOT_FILES.test(f) || /^\d/.test(path.posix.basename(f))) continue;
    if (!out.includes(f)) out.push(f);
  }
  return out;
}

const RULE_WORDS = ["title", "statement", "applies_when", "do", "dont", "why", "example"];

// a rule in one line: what to do, then when it applies, what to do and not to do, and why. One that Geniffy has not
// worded that way yet says its statement
function ruleLine(r) {
  const part = (label, text) => (String(text || "").trim() ? ` ${label}: ${String(text).trim()}` : "");
  const said = String(r.title || "").trim();
  if (!said) return `- Rule: ${String(r.statement).trim()}${r.applies_when ? ` (when: ${r.applies_when})` : ""}`;
  return `- Rule: ${said}${/[.!?]$/.test(said) ? "" : "."}${part("When", r.applies_when)}${part("Do", r.do)}` +
    `${part("Don't", r.dont)}${part("Why", r.why)}`;
}

const key = (f) => String(f || "").trim().replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();

export function keepKnown(project, listed, gone = []) {
  const skills = (Array.isArray(listed?.skills) ? listed.skills : []).filter((s) => (s?.review || "live") === "live");
  const attempts = (Array.isArray(listed?.attempts) ? listed.attempts : [])
    .filter((a) => Number.isInteger(a?.id) && (a.review || "live") === "live" && !gone.includes(a.id));
  const rules = (Array.isArray(listed?.rules) ? listed.rules : []).filter((r) => Number.isInteger(r?.id));
  const files = {};
  const add = (f, id, kind) => {
    const k = key(f);
    if (!k || k.startsWith("/") || /^[a-z]:\//.test(k) || k.split("/").includes("..")) return;
    files[k] = [...(files[k] || []).filter((x) => x.id !== id), { id, kind }];
  };
  for (const a of attempts) for (const f of a.mentions?.files || []) add(f, a.id, "attempt");
  for (const r of rules) for (const f of filesNamed(RULE_WORDS.map((k) => r[k] || "").join(" "))) add(f, r.id, "rule");
  const out = { at: Date.now(), skills: skills.length, attempts: attempts.length, rules: rules.length, files };
  writeJson(knownName(project), out);
  return out;
}

export function known(project) {
  const r = readJson(knownName(project));
  return r && Date.now() - (r.at || 0) < KNOWN_FOR_MS ? r : null;
}

const recalled = (session) => readJson(recalledName(session))?.ids || [];
const markRecalled = (session, ids) =>
  writeJson(recalledName(session), { ids: [...new Set([...recalled(session), ...ids])], at: Date.now() });

// ── a prompt ─────────────────────────────────────────────────────────────────────────────────────────────────
// Resolves to { text, notice } for the agent to get with the prompt, or null: a short or slash prompt, a project with
// nothing learned, nothing that bears on it, or all of it told already this session.
export async function recallForPrompt({ session, project, prompt }) {
  const words = String(prompt || "").trim();
  if (!credentials() || words.startsWith("/") || words.split(/\s+/).length < 4) return null;
  const k = known(project);
  if (!k || !(k.skills + k.attempts)) return null;
  let found;
  try {
    found = await tool("skills", { project, error: scrub(words).slice(0, 2000), limit: 2, ...asking(session) }, { timeoutMs: 2500 });
  } catch {
    return null;
  }
  const told = recalled(session);
  const skills = (Array.isArray(found?.skills) ? found.skills : [])
    .filter((s) => Number.isInteger(s?.id) && !told.includes(s.id) && typeof s.card === "string" && s.card.trim());
  const tried = (Array.isArray(found?.attempts) ? found.attempts : [])
    .filter((a) => Number.isInteger(a?.id) && !told.includes(a.id) && typeof a.line === "string" && a.line.trim());
  if (!skills.length && !tried.length) return null;
  markRecalled(session, [...skills, ...tried].map((x) => x.id));
  const parts = ["Geniffy: from earlier sessions on this project, this may bear on what was just asked. Check that it " +
    "fits before you use it, and say so when it does not."];
  if (skills.length) parts.push(skills.map((s) => s.card.trim()).join("\n\n"));
  if (tried.length) parts.push("Tried before and did not work:\n" + tried.map((a) => a.line.trim()).join("\n"));
  const n = skills.length + tried.length;
  return { text: parts.join("\n\n"), notice: `Geniffy recalled ${n === 1 ? "one thing" : `${n} things`} for this prompt.` };
}

// ── an edit ──────────────────────────────────────────────────────────────────────────────────────────────────
// A folder can have two spellings: the one the agent was started in, and the real one, which git answers with. They
// differ where a link or a short Windows name is on the way to it. A file that is not there yet is in a folder that is.
export function real(p) {
  const left = [];
  for (let at = path.resolve(p); ; at = path.dirname(at)) {
    try {
      return path.join(fs.realpathSync.native(at), ...left);
    } catch {
      if (path.dirname(at) === at) return path.resolve(p);
      left.unshift(path.basename(at));
    }
  }
}

function inside(root, file) {
  const rel = path.relative(root, file);
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? key(rel) : null;
}

// The file as the project's memory names it: relative to the repository, or to the folder the agent is in.
export function fileKeys(file, cwd) {
  const here = cwd || process.cwd();
  const abs = path.resolve(here, String(file || "")), name = path.basename(abs);
  const root = repoRoot(cwd) || here;
  return { rel: inside(root, abs) || inside(real(root), path.join(real(path.dirname(abs)), name)), base: key(name) };
}

export function namesFile(project, file, cwd) {
  const k = known(project);
  if (!k || !k.files || !Object.keys(k.files).length) return [];
  const { rel, base } = fileKeys(file, cwd);
  const hits = [];
  for (const [f, ids] of Object.entries(k.files)) {
    const same = (rel && (f === rel || rel.endsWith(`/${f}`))) || (!f.includes("/") && f === base);
    if (same) hits.push(...ids);
  }
  return hits;
}

// Resolves to { text, notice } before the edit, or null (nearly always, after one file read). A file that many things
// name gets them a few at a time, the next ones with its next edit.
const MOST_SAID = 6;

export async function beforeEdit({ session, project, file, cwd }) {
  if (!credentials() || !file) return null;
  const told = recalled(session);
  const hits = namesFile(project, file, cwd).filter((h) => !told.includes(h.id));
  if (!hits.length) return null;
  let listed;
  try {
    listed = await tool("skills", { project, limit: 50, ...asking(session) }, { timeoutMs: 3000 });
  } catch {
    return null;
  }
  const ids = new Set(hits.map((h) => h.id).slice(0, MOST_SAID));
  const lines = [
    ...(Array.isArray(listed?.attempts) ? listed.attempts : [])
      .filter((a) => ids.has(a?.id) && typeof a.line === "string" && a.line.trim()).map((a) => a.line.trim()),
    ...(Array.isArray(listed?.rules) ? listed.rules : [])
      .filter((r) => ids.has(r?.id) && String(r.title || r.statement || "").trim()).map(ruleLine),
  ];
  markRecalled(session, [...ids]);
  if (!lines.length) return null;
  const name = path.basename(String(file));
  return {
    text: `Geniffy: before you change ${name}, this project learned in earlier sessions:\n${lines.join("\n")}\n` +
      "Keep it in mind for this change. Nothing is stopped.",
    notice: `Geniffy: what this project learned about ${name}.`,
  };
}
