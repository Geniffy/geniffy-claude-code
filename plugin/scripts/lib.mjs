// Shared by every script in the plugin: where its files live, the sign-in, calls to the Geniffy memory
// tools, and which project a session is in. Node 18 or later, no dependencies.
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { alone, read, remove, take, write } from "./files.mjs";
import { placesIn } from "./places.mjs";
import { scrub } from "./scrub.mjs";

export { scrub } from "./scrub.mjs";   // skills.mjs, the same file in every Geniffy add-on, takes it from here

// Which coding tool this add-on is for, as Geniffy knows it and as a person calls it, and the add-on's own version.
export const TOOL = "claude-code";
export const TOOL_NAME = "Claude Code";
export function addonVersion() {
  try {
    return String(JSON.parse(fs.readFileSync(new URL("../.claude-plugin/plugin.json", import.meta.url), "utf8")).version || "");
  } catch {
    return "";
  }
}

// Said with every read of what the project learned: a rule or a skill kept to one coding tool reaches that tool, and
// the Sessions page shows what this session was given.
export const asking = (session) => ({ tool: TOOL, ...(session ? { session: String(session).slice(0, 200) } : {}) });

export const API = (process.env.GENIFFY_API_URL || "https://api.geniffy.com").replace(/\/+$/, "");
export const MCP_URL = `${API}/mcp`;
export const SCOPES = "memory:read memory:write";
const PROTOCOL = "2025-11-25";

// Everything the plugin keeps on this computer. Not the plugin's own data folder: the MCP sign-in helper
// runs without that folder's path, and it has to find the same sign-in as the hooks.
export const HOME = process.env.GENIFFY_PLUGIN_HOME || path.join(os.homedir(), ".geniffy", "claude-code");
const file = (name) => path.join(HOME, name);
// a session or a project as the name of a file
export const safe = (name) => String(name || "unknown").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 120);

// ── files ───────────────────────────────────────────────────────────────────────────────────────────────
export const readJson = (name) => read(file(name));
export const writeJson = (name, value) => write(file(name), value);
export const removeFile = (name) => remove(file(name));

// Cleared out as they get old: prompts and saves left behind by turns that never finished, and what a session was
// handed, warned about or told, after a couple of days; where a session's saves stopped, after a year, so a session
// opened again months later is not saved a second time. A save still waiting (*.job.json) is outbox.mjs's to send or to
// let go.
const DAY = 24 * 3600_000;
export function sweepTurns(olderThanMs = 2 * DAY) {
  for (const [dir, age] of [["turns", olderThanMs], ["warned", olderThanMs], ["handed", olderThanMs], ["recalled", olderThanMs],
                            ["locks", olderThanMs], ["cursors", 365 * DAY], ["heads", 365 * DAY]]) {
    try {
      for (const f of fs.readdirSync(file(dir))) {
        if (f.endsWith(".job.json")) continue;
        const p = path.join(file(dir), f);
        if (Date.now() - fs.statSync(p).mtimeMs > age) remove(p);
      }
    } catch {}
  }
}

export const state = () => readJson("state.json") || {};
// One change after another, so a save that ends as someone pauses never writes over the pause.
export const setState = (patch) => alone(file("locks/state"), () => writeJson("state.json", { ...state(), ...patch }));
// resumed_at: when a pause ended. Nothing from before it goes any more, whichever hooks ran in the pause (save.mjs).
export const setPaused = (paused) =>
  setState({ paused, ...(!paused && state().paused ? { resumed_at: new Date().toISOString() } : {}) });

// ── the sign-in ─────────────────────────────────────────────────────────────────────────────────────────
export class NotSignedIn extends Error {
  constructor(message = "Not signed in to Geniffy. Run /geniffy:login.") {
    super(message);
    this.name = "NotSignedIn";
  }
}

// One sign-in for each place this computer saves into (Personal, a team), and which one each repository uses
// (places.mjs). A script works with its folder's: a hook names the folder with workIn() as soon as it has it, or with
// inFolder() when it may well need no sign-in at all (nothing is read until one is); anything else works in the folder
// it runs in.
export const places = placesIn(HOME);
let here = null, folder = null;
export function workIn(dir, opts) {
  folder = dir;
  here = places.whereSaves(dir, opts);
  return here;
}
export function inFolder(dir) {
  folder = dir;
  here = null;
}
export const where = () => here || (here = places.whereSaves(folder || projectDir()));
export const signedInAnywhere = () => Boolean(apiKey() || places.signIns().length);
// how a place is said: "Acme", or "Personal"
export const placeName = (at) => (at?.id ? at.name : "Personal");
export const listed = (names, and = "and") => (names.length < 2 ? names.join("")
  : `${names.slice(0, -1).join(", ")} ${and} ${names.at(-1)}`);

// Where this folder saves and why, as /geniffy:status and /geniffy:login say it.
export function savesInto(at) {
  return at.how === "chosen" ? `This folder saves into ${placeName(at)}: you chose it here.`
    : at.how === "owner" ? `This folder saves into ${placeName(at)}, like your other ${at.owner} repositories.`
    : `This folder saves into ${placeName(at)}.`;
}

// What the person is told about where a folder saves, each said once (a team's sign-in that ended, where a folder
// saves the first time it is used on a computer signed in to more than one place), or each day (a folder that saves
// nowhere): { once, off }. off: why Geniffy is off in this folder, when it is.
export function aboutPlaces(at) {
  const once = places.ended().map((e) => `${String(e.why || `This computer's sign-in to ${e.name} ended.`).trim()
    .replace(/\s*Sign in again to choose where your agent saves\.?$/, "").replace(/[.\s]+$/, "")}. Sign in again to choose where your agent ` +
    "saves: /geniffy:login.");
  const all = places.signIns();
  if (at.first && all.length > 1) {
    const others = all.filter((s) => s.id !== at.id).map(placeName);
    once.push(at.how === "owner"
      ? `Geniffy saves this folder into ${placeName(at)}, like your other ${at.owner} repositories. To choose another ` +
        "place, run /geniffy:login here."
      : `Geniffy saves this folder into ${placeName(at)}. To save it into ${listed(others, "or")} instead, run ` +
        "/geniffy:login here and choose it.");
  }
  const off = at.why === "gone"
    ? `it saves into ${placeName(at)}, and this computer is no longer signed in to ${at.id ? "that team" : "Personal"}.`
    : at.why === "choose" ? `this computer is signed in to ${listed(at.names)}, and no place was chosen for this folder.`
    : null;
  return { once, off };
}

// On a server or in CI there is no browser: a key from the Geniffy app works instead of a sign-in, and is used first.
export const apiKey = () => (process.env.GENIFFY_API_KEY || "").trim();

// ── trust ───────────────────────────────────────────────────────────────────────────────────────────────
// Claude Code asks once per folder whether to trust it, and every session you open yourself is in a folder you
// trusted. A session in a folder nobody ever trusted is a script running Claude over code it was handed (a pull
// request, a download): that is where instructions planted in a repository come from, so Geniffy saves nothing from
// it and hands it nothing, unless this computer was given a key on purpose (GENIFFY_API_KEY: a server, CI, a cloud
// session) or it is a Claude Code cloud session. When Claude Code's own settings can't be read, as before.
const sameDir = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
const slashes = (p) => String(p).replace(/\\/g, "/").replace(/\/+$/, "");

export function trusted(cwd) {
  if (apiKey() || process.env.CLAUDE_CODE_REMOTE === "true") return true;
  let projects;
  try {
    const config = JSON.parse(fs.readFileSync(path.join(process.env.CLAUDE_CONFIG_DIR || os.homedir(), ".claude.json"), "utf8"));
    projects = config && typeof config.projects === "object" ? config.projects : null;
  } catch {
    return true;
  }
  if (!projects) return true;
  const said = Object.entries(projects).map(([dir, v]) => [slashes(dir), v?.hasTrustDialogAccepted === true]);
  let dir = slashes(path.resolve(cwd || process.cwd()));
  if (sameDir(dir, slashes(os.homedir()))) return true;   // Claude Code does not keep trust for the home folder itself
  for (;;) {
    if (said.some(([d, yes]) => yes && sameDir(d, dir))) return true;
    const up = slashes(path.posix.dirname(dir));
    if (!up || up === dir || up === ".") return false;
    dir = up;
  }
}

export const credentials = () => (apiKey() ? { api_key: true, scope: SCOPES } : where().file ? read(where().file) : null);

// Saving needs a sign-in that allowed it, and saving not paused.
export const canSave = () => {
  const creds = credentials();
  return Boolean(creds && String(creds.scope || "").includes("memory:write") && !state().paused);
};

let metadata;
export async function discover() {
  if (!metadata) {
    const res = await fetchWithin(`${API}/.well-known/oauth-authorization-server`, {}, 8000);
    if (!res.ok) throw new Error(`Geniffy's sign-in is not reachable (HTTP ${res.status}).`);
    metadata = await res.json();
  }
  return metadata;
}

export function pkce() {
  const verifier = randomBytes(48).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

// A refresh token works once: Geniffy treats a second use as theft and ends the sign-in. Several hooks and
// the MCP helper can need a fresh token at the same moment, so a refresh happens under a lock, and whoever
// gets the lock second finds the token already refreshed.
async function withLock(fn) {
  fs.mkdirSync(HOME, { recursive: true, mode: 0o700 });
  const lock = file("refresh.lock");
  const deadline = Date.now() + 8000;
  while (!take(lock)) {
    try {
      if (Date.now() - fs.statSync(lock).mtimeMs > 20000) remove(lock);
    } catch {}
    if (Date.now() > deadline) return null;
    await new Promise((r) => setTimeout(r, 100));
  }
  try {
    return await fn();
  } finally {
    remove(lock);
  }
}

const FRESH_FOR_MS = 60_000;

// A sign-in Geniffy ended: deleted here, and a team's said once, in Geniffy's words when it gave its reason.
function ended(at, why) {
  places.drop(at, why);
  here = null;
}

// A token that works for at least another minute, refreshed if it needs to be; null when signed out. at: the sign-in
// to use (places.whereSaves), by default the one this process works with, its folder's.
export async function accessToken({ force = false, at = where() } = {}) {
  if (apiKey()) return apiKey();
  if (!at.file) return null;
  let creds = read(at.file);
  if (!creds) return null;
  if (!force && creds.expires_at - Date.now() > FRESH_FOR_MS) return creds.access_token;
  const seen = creds.access_token;
  return withLock(async () => {
    creds = read(at.file);
    if (!creds) return null;
    if (creds.access_token !== seen || (!force && creds.expires_at - Date.now() > FRESH_FOR_MS)) {
      return creds.access_token; // another process refreshed while this one waited
    }
    const meta = await discover();
    const res = await fetchWithin(meta.token_endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: creds.refresh_token,
                                  client_id: creds.client_id, resource: MCP_URL }),
    }, 8000);
    if (!res.ok) {
      // Only a refusal of the refresh token itself means the sign-in is over; anything else may pass.
      const body = await res.json().catch(() => ({}));
      if (body.error === "invalid_grant" || body.error === "invalid_client") {
        ended(at, body.geniffy_reason ? body.error_description : null);
      }
      return null;
    }
    const t = await res.json();
    // Every answer names the place the sign-in reaches (a Geniffy from before teams names none: Personal).
    const file = places.rewrite(at.file, {
      ...creds, access_token: t.access_token, refresh_token: t.refresh_token || creds.refresh_token,
      expires_at: Date.now() + (t.expires_in || 3600) * 1000, scope: t.scope || creds.scope,
    }, t.geniffy_place || creds.place);
    if (file !== at.file) here = null;
    return t.access_token;
  });
}

// ── the memory tools ────────────────────────────────────────────────────────────────────────────────────
export class ToolError extends Error {
  name = "ToolError";
}

// Two things no memory can hold, as JSON spells them: a zero byte (some programs print them) and half an emoji (a long
// output cut through one). Either would have the whole call refused, and a save refused again every time it is sent. An
// escaped backslash is stepped over, so "\\u0000" in someone's code stays, and JSON.stringify writes a whole emoji as it is.
const keepable = (json) => json.replace(/(\\\\)|\\u(?:0000|d[89a-f][0-9a-f]{2})/gi, "$1");

async function rpc(token, method, params, timeoutMs) {
  return fetchWithin(MCP_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream",
               "MCP-Protocol-Version": PROTOCOL, Authorization: `Bearer ${token}` },
    body: keepable(JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })),
  }, timeoutMs);
}

// One JSON-RPC call to Geniffy's MCP server with this computer's sign-in, retried once with a fresh token
// when the server says the token is no longer good. at: the sign-in to call with, by default this process's.
export async function call(method, params = {}, { timeoutMs = 15000, at = where() } = {}) {
  let token = await accessToken({ at });
  if (!token) throw new NotSignedIn();
  let res = await rpc(token, method, params, timeoutMs);
  if (res.status === 401) {
    token = await accessToken({ force: true, at });
    if (!token) throw new NotSignedIn();
    res = await rpc(token, method, params, timeoutMs);
    if (res.status === 401) throw new NotSignedIn();
  }
  const body = await res.json().catch(() => null);
  // A sign-in into a team its person is no longer in: it is over, and the person is told once why.
  if (res.status === 403 && body?.error?.data?.reason === "not_in_team" && !apiKey()) {
    if (at.file && at.id) ended(at, body.error.message);
    throw new NotSignedIn(String(body.error.message || "Not signed in to Geniffy. Run /geniffy:login."));
  }
  if (!res.ok || !body) throw new ToolError(`Geniffy answered HTTP ${res.status}.`);
  // refused, said with why (code): an older Geniffy that has no such tool answers -32601 or -32602
  if (body.error) throw Object.assign(new ToolError(body.error.message || "Geniffy refused the call."), { code: body.error.code });
  return body.result;
}

export async function tool(name, args = {}, opts) {
  const result = await call("tools/call", { name, arguments: args }, opts);
  if (result.isError) throw new ToolError(result.content?.[0]?.text || `${name} failed.`);
  return result.structuredContent ?? JSON.parse(result.content?.[0]?.text || "{}");
}

export async function fetchWithin(url, init, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(timer);
  }
}

// ── one exchange, without a transcript ──────────────────────────────────────────────────────────────────
// Where Claude Code keeps no transcript (claude -p --no-session-persistence), a turn is its prompts and Claude's last
// words: code blocks left out (code lives in the repository, and a memory is for what was decided), secrets removed,
// and each side kept short.
const PER_SIDE = 4000;

function tidy(text) {
  const prose = String(text || "").replace(/```[\s\S]*?(?:```|$)/g, "[code left out]");
  const clean = scrub(prose).replace(/\n{3,}/g, "\n\n").trim();
  return clean.length > PER_SIDE ? `${clean.slice(0, PER_SIDE - 1).trimEnd()}…` : clean;
}

// The conversation to save for one turn, or null when there is nothing worth a memory.
export function exchange(prompts, reply) {
  const said = prompts.map(tidy).filter(Boolean).join("\n\n");
  const answer = tidy(reply);
  if (!said || said.replace(/\[code left out\]|\[secret removed\]/g, "").trim().length < 12) return null;
  const messages = [{ role: "user", content: said }];
  if (answer) messages.push({ role: "assistant", content: answer });
  return messages;
}

// ── the session and its project ─────────────────────────────────────────────────────────────────────────
// Where a session's last save stopped: { bytes, time, ids, open, subs, partly, after }. after: nothing at or before this
// moment is ever sent (it happened while saving was paused, or in a folder nobody trusted).
const cursorFile = (session) => path.join("cursors", `${safe(session)}.json`);
export const cursorOf = (session) => readJson(cursorFile(session));
// since: what the place read as when this save began. One moved further meanwhile (saving was paused) stays there.
export function keepCursor(session, patch, since) {
  const { line, ...was } = cursorOf(session) || {};   // line: how an add-on from before 0.7 kept its place
  const moved = since !== undefined && was.at !== since && was.bytes > patch.bytes;
  const next = { ...was, ...patch, ...(moved ? { bytes: was.bytes } : {}), at: new Date().toISOString() };
  writeJson(cursorFile(session), next);
  return next;
}

// The commit the folder was on when the session last looked, { head, at }, so the next save can say which are new.
const headFile = (session) => path.join("heads", `${safe(session)}.json`);
export const sessionHead = (session) => readJson(headFile(session));
export const setSessionHead = (session, head, at = new Date().toISOString()) => writeJson(headFile(session), { head, at });

// The tools Claude runs a command with: on Windows it may have PowerShell beside Bash, or instead of it.
export const COMMANDS = new Set(["Bash", "PowerShell"]);

// The folder the session was opened in. A hook's cwd follows Claude's own cd, and the project is still the same one.
export const projectDir = (input) => process.env.CLAUDE_PROJECT_DIR || input?.cwd || process.cwd();

// The project's name: its folder's. A git worktree works on the same project as the folder it was made from, whoever
// made it (Claude Code puts its own in app/.claude/worktrees/brave-fox), so it learns from it and teaches it.
export function projectName(dir) {
  const full = path.resolve(dir || process.cwd()).replace(/[\\/]\.claude[\\/]worktrees[\\/].*$/, "");
  return path.basename(madeFrom(full) || full).slice(0, 200) || "a project";   // Geniffy takes a name of up to 200
}

// a linked worktree's .git is a file that says where the repository is: "gitdir: /work/app/.git/worktrees/brave-fox"
function madeFrom(dir) {
  try {
    const at = /^gitdir:\s*(.+?)[\\/]\.git[\\/]worktrees[\\/]/.exec(fs.readFileSync(path.join(dir, ".git"), "utf8"));
    return at && path.resolve(dir, at[1]);
  } catch {
    return null;
  }
}

// ── hooks ───────────────────────────────────────────────────────────────────────────────────────────────
export async function hookInput() {
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  try {
    return JSON.parse(raw || "{}");
  } catch {
    return {};
  }
}

export function reply(obj) {
  process.stdout.write(JSON.stringify(obj));
}

// A session's prompts wait here until Claude finishes the turn they belong to.
export const turnFile = (session) => path.join("turns", `${safe(session)}.json`);

// Each save waits here as a job until it is done (outbox.mjs, save.mjs). Its name says whose it is and since when.
export const jobFile = (session) => path.join("turns", `${safe(session)}.${Date.now()}-${process.pid}.job.json`);
export const jobSince = (name) => Number(/\.(\d+)-\d+\.job\.json$/.exec(name)?.[1]) || 0;
export function jobs() {
  try {
    return fs.readdirSync(file("turns")).filter((f) => f.endsWith(".job.json")).map((f) => path.join("turns", f));
  } catch {
    return [];
  }
}
export const jobsWaiting = (session) => jobs().filter((f) => path.basename(f).startsWith(`${safe(session)}.`)).length;
