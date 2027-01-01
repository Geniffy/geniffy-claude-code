// What the tests share: every script run the way Claude Code runs it (a process of its own, the hook's JSON on stdin), a
// signed-in plugin against a stand-in Geniffy, a small repository, and a session's transcript as Claude Code writes it.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startFake } from "./fake-geniffy.mjs";

export const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "plugin", "scripts");

const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

// The saves this computer still has to do: { name, job }, one that failed among them.
export function jobs(home) {
  const turns = path.join(home, "turns");
  return (fs.existsSync(turns) ? fs.readdirSync(turns) : []).filter((f) => f.endsWith(".job.json")).flatMap((name) => {
    try {
      return [{ name, job: JSON.parse(fs.readFileSync(path.join(turns, name), "utf8")) }];
    } catch {
      return [];     // done, or being written, this very moment
    }
  });
}

// The save goes on after its hook is done: wait until every job of this computer's is finished, or has failed.
export async function settled(home, ms = 20_000) {
  for (const until = Date.now() + ms; Date.now() < until; await pause(25)) {
    if (jobs(home).every((j) => j.job.failed)) return;
  }
  throw new Error("a save did not finish");
}

// A save that failed and is sent again by a process of its own still reads as failed until that process has run, so
// settled() is too early for it: wait for what the second try does, and say whether it came.
export async function until(check, ms = 20_000) {
  for (const end = Date.now() + ms; Date.now() < end; await pause(50)) if (check()) return true;
  return check();
}

// wait: false leaves the save running behind the hook, as Claude Code sees it
export function run(script, { input = {}, args = [], env, cwd, onStdout, wait = true } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(SCRIPTS, script), ...args], { env, cwd, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; onStdout?.(out); });
    child.stderr.on("data", (d) => { err += d; });
    child.on("close", async (code) => {
      try {
        if (script === "capture.mjs" && wait) await settled(env.GENIFFY_PLUGIN_HOME);
        resolve({ code, out, err });
      } catch (e) {
        reject(e);
      }
    });
    child.stdin.end(JSON.stringify(input));
  });
}

// No Claude Code settings here (so every folder is trusted, as before 0.5), no key, no project folder in the environment.
export async function setup(opts) {
  const fake = await startFake(opts);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "geniffy-cc-"));
  const env = { ...process.env, GENIFFY_API_URL: fake.base, GENIFFY_PLUGIN_HOME: home, GENIFFY_NO_BROWSER: "1",
                CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_REMOTE: "", CLAUDE_PROJECT_DIR: "", GENIFFY_API_KEY: "",
                GENIFFY_EDIT_LINES: "", CLAUDE_CODE_SESSIONEND_HOOKS_TIMEOUT_MS: "" };
  return { fake, home, env };
}

// Signed in without the browser: the fake's tokens are issued as its sign-in would.
export function signIn(fake, home) {
  fake.s.access.set("gnf_at_test", { exp: Date.now() + 3600_000, family: "f" });
  fs.writeFileSync(path.join(home, "credentials.json"), JSON.stringify({
    access_token: "gnf_at_test", refresh_token: "gnf_rt_test", client_id: "c", expires_at: Date.now() + 3600_000,
    scope: "memory:read memory:write" }));
}
export async function signedIn(opts) {
  const world = await setup(opts);
  signIn(world.fake, world.home);
  return world;
}

export function repo(name = "shipments-", files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), name));
  const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  git("init", "-q");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  git("remote", "add", "origin", "https://x-access-token:s3cr3t@github.com/acme/shipments.git");
  const all = { "manage.py": "print('migrate')\n", "tests/fixtures/sample.db": "db", "src/v4.css": "a{}", ...files };
  for (const [f, text] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  git("add", ".");
  git("commit", "-q", "-m", "first");
  return { dir, git };
}

// ── a session's transcript ──────────────────────────────────────────────────────────────────────────────
// Its lines are timed from now on, a second apart, as they are when Claude Code writes them.
let clock = 0;
export const moment = () => new Date(Date.now() + 1000 + 1000 * clock++).toISOString();
const entry = (type, message, extra) => ({ type, message, timestamp: moment(), version: "2.1.337", gitBranch: "fix/fixture", ...extra });

export const typed = (text, extra) => entry("user", { role: "user", content: text }, extra);
let answers = 0;
export const answer = (content, { model = "claude-sonnet-5-5", id = `msg_${++answers}`, usage, ...extra } = {}) =>
  entry("assistant", { role: "assistant", id, model, ...(usage ? { usage } : {}),
                       content: typeof content === "string" ? [{ type: "text", text: content }] : content }, extra);
export const calls = (id, name, input) => ({ type: "tool_use", id, name, input });
export const result = (id, output, { failed, ...extra } = {}) => entry("user", { role: "user", content: [
  { type: "tool_result", tool_use_id: id, content: output, ...(failed ? { is_error: true } : {}) }] }, extra);

export const write = (file, ...entries) => fs.appendFileSync(file, entries.map((e) => JSON.stringify(e) + "\n").join(""));
export const said = (save) => save.messages.map((m) => m.content);
