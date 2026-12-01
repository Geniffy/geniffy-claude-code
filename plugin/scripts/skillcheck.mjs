// Before any skill is handed out at session start, each of this project's skills is checked against the code on
// disk: a file it names that is not in the project, or a name nothing in the repository holds any more. Geniffy then
// sets the skill aside (parked, never handed out); found again on a later check, it is live again; still missing a
// day later, the code it was for has changed and it retires. Commands are not checked: a program missing from one
// laptop says nothing about the code. Only what the check can be sure of counts: an absolute path is another
// computer's, and a folder that is not a git repository is not checked at all.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { tool } from "./lib.mjs";

const git = (args, cwd, timeout = 3000) =>
  execFileSync("git", args, { cwd, stdio: ["ignore", "pipe", "ignore"], timeout, maxBuffer: 64 * 1024 * 1024 }).toString();

export function repoRoot(cwd) {
  try {
    return git(["rev-parse", "--show-toplevel"], cwd || process.cwd(), 2000).trim() || null;
  } catch {
    return null;
  }
}

// a file as a session wrote it, relative to where it ran: "src/dates.ts", "./app.yml", "src/dates.ts:42". Not one in
// a home folder or a variable ("~/.bashrc", "$HOME/x"): those are this computer's, not the project's
function relativeFile(f) {
  const s = String(f || "").trim().replace(/\\/g, "/").replace(/:\d+(?::\d+)?$/, "").replace(/^\.\//, "");
  if (!s || /^[~$%]/.test(s) || path.isAbsolute(s) || /^[a-zA-Z]:\//.test(s) || s.split("/").includes("..")) return null;
  return /\.[A-Za-z0-9]+$/.test(s) || s.includes("/") ? s : null;
}

// a name worth looking for in the code: one that reads like code (clock.today(), parse_date, getUserById), looked
// for without its brackets. Not an error code or a setting in capitals (ECONNREFUSED, MSYS_NO_PATHCONV): those live
// in logs and environments, never in the code, so their absence says nothing
function symbolOf(s) {
  const raw = String(s || "").trim();
  const m = raw.replace(/\(.*\)$/, "");
  if (!/^[A-Za-z_$][\w$.:-]{3,80}$/.test(m) || m === m.toUpperCase()) return null;
  return /[.(_]|[a-z][A-Z]/.test(raw) ? m : null;
}

// a file git is told to ignore (a build's output, a dependency) may come and go without the code changing
function ignored(f, root) {
  try {
    git(["check-ignore", "-q", "--", f], root, 2000);
    return true;
  } catch {
    return false;
  }
}

export function missingOnDisk(mentions, root, cwd = root) {
  const out = [];
  let tracked = null;
  const isTracked = (f) => {
    if (tracked === null) {
      try {
        tracked = git(["ls-files"], root, 5000).split("\n").filter(Boolean);
      } catch {
        tracked = [];
      }
    }
    return tracked.some((p) => p === f || p.endsWith(`/${f}`));
  };
  for (const raw of mentions?.files || []) {
    const f = relativeFile(raw);
    if (!f) continue;
    const here = [root, cwd].some((base) => base && fs.existsSync(path.join(base, f)));
    if (!here && !isTracked(f) && !ignored(f, root)) out.push(raw);
  }
  for (const raw of mentions?.symbols || []) {
    const sym = symbolOf(raw);
    if (!sym) continue;
    try {
      git(["grep", "-q", "-F", "--", sym], root);
    } catch (e) {
      if (e?.status === 1) out.push(raw);   // 1 is "not found"; anything else (a timeout, no git) says nothing
    }
  }
  return out;
}

// Checks this project's skills within a time budget, the ones with something missing or parked first. A skill that is
// live with everything there needs no call.
export async function checkSkills(project, cwd, { most = 30, calls = 5, budgetMs = 4500 } = {}) {
  const until = Date.now() + budgetMs;
  const root = repoRoot(cwd);
  if (!root) return { checked: 0, parked: 0 };
  let listed;
  try {
    listed = await tool("skills", { project, limit: most }, { timeoutMs: 3000 });
  } catch {
    return { checked: 0, parked: 0 };
  }
  const due = [];
  for (const s of (Array.isArray(listed?.skills) ? listed.skills : []).slice(0, most)) {
    if (typeof s?.id !== "number" || Date.now() > until) continue;
    const missing = missingOnDisk(s.mentions, root, cwd);
    if (missing.length || s.review === "parked") due.push({ id: s.id, ok: !missing.length, missing });
  }
  let checked = 0, parked = 0;
  for (const d of due.slice(0, calls)) {
    if (Date.now() > until) break;
    try {
      const out = await tool("check_skill", d, { timeoutMs: Math.max(500, Math.min(2500, until - Date.now())) });
      checked += 1;
      if (out?.review === "parked" || out?.status === "ended") parked += 1;
    } catch {
      // a Geniffy from before skills, or a sign-in that only reads: nothing is set aside
    }
  }
  return { checked, parked };
}
