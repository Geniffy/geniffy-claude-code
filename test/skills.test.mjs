// Skills in Claude Code: the moment a command fails, the fix this project learned for that error is handed to Claude
// beside it (secrets removed before the error leaves the laptop), and nothing is said when there is nothing to hand
// over; at session start each skill is checked against the code on disk, and one whose file or name is gone is set
// aside before the briefing, while error codes, other computers' paths and ignored files never set one aside.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { startFake } from "./fake-geniffy.mjs";

const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "plugin", "scripts");

function run(script, { input = {}, env } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(SCRIPTS, script)], { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("close", (code) => resolve({ code, out, err }));
    child.stdin.end(JSON.stringify(input));
  });
}

async function signedIn() {
  const fake = await startFake();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "geniffy-cc-k-"));
  const env = { ...process.env, GENIFFY_API_URL: fake.base, GENIFFY_PLUGIN_HOME: home, GENIFFY_NO_BROWSER: "1" };
  const access = "gnf_at_test";
  fake.s.access.set(access, { exp: Date.now() + 3600_000, family: "f" });
  fs.writeFileSync(path.join(home, "credentials.json"), JSON.stringify({
    access_token: access, refresh_token: "gnf_rt_test", client_id: "c", expires_at: Date.now() + 3600_000,
    scope: "memory:read memory:write" }));
  return { fake, home, env };
}

const CARD = "Skill: Date tests that fail only on CI in the evening: use the project's clock helper\n" +
  "Use it when: date tests pass on a laptop but fail on CI after 18:30 IST\nSteps:\n" +
  "1. Replace new Date() with clock.today() in src/dates.ts\n2. Run TZ=UTC npm test -- dates\n" +
  "How to check: the date tests pass with TZ=UTC";
const DATES = { id: 9, only: "dates.test", card: CARD, review: "live",
                mentions: { files: ["src/dates.ts"], commands: ["TZ=UTC npm test -- dates"], symbols: ["clock.today()"] } };

const failure = (cwd, extra = {}) => ({
  hook_event_name: "PostToolUseFailure", session_id: "s1", cwd, tool_name: "Bash", tool_use_id: "t1",
  tool_input: { command: "npm test -- dates" }, is_interrupt: false,
  error: "Exit code 1\nFAIL src/dates.test.ts\n  expected 2026-11-30 received 2026-12-01\n" +
         "  at Object.<anonymous> (src/dates.test.ts:12:5)\nkey sk-" + "ant-abcdefghijklmnop1234 in env", ...extra });

test("a failed command gets the fix this project learned for that error, beside the error", async () => {
  const { fake, env } = await signedIn();
  fake.s.skills = [DATES];
  try {
    const r = await run("recall.mjs", { input: failure(path.join(os.tmpdir(), "shop")), env });
    assert.equal(r.code, 0, r.err);
    const out = JSON.parse(r.out);
    assert.equal(out.hookSpecificOutput.hookEventName, "PostToolUseFailure");
    assert.match(out.hookSpecificOutput.additionalContext, /^Geniffy: this project has a proven fix for an error like this one/);
    assert.ok(out.hookSpecificOutput.additionalContext.includes(CARD));
    assert.match(out.hookSpecificOutput.additionalContext, /Check that it fits this error before following it/);
    assert.equal(out.systemMessage, "Geniffy found a proven fix for this error.");
    const [asked] = fake.s.matched;
    assert.equal(asked.project, "shop");
    assert.ok(asked.error.startsWith("Exit code 1\nFAIL src/dates.test.ts"));
    assert.ok(asked.error.endsWith("\n$ npm test -- dates"), "the command that raised it goes with it");
    assert.ok(!asked.error.includes("sk-ant-"), "a secret in the error never leaves the laptop");
  } finally {
    await fake.close();
  }
});

test("a long error sends its first and last lines, where a traceback says what it was", async () => {
  const { fake, env } = await signedIn();
  fake.s.skills = [];
  try {
    const frames = Array.from({ length: 30 }, (_, i) => `  File "app/mod${i}.py", line ${i + 1}, in step${i}`);
    const error = ["Exit code 1", "Traceback (most recent call last):", ...frames,
      "psycopg.OperationalError: FATAL: sorry, too many clients already"].join("\n");
    const input = failure(path.join(os.tmpdir(), "billing"), { error, tool_input: { command: "python -m worker" } });
    const r = await run("recall.mjs", { input, env });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, "", "no skill fits: quiet");
    const [asked] = fake.s.matched;
    assert.ok(asked.error.startsWith("Exit code 1\nTraceback (most recent call last):"));
    assert.ok(asked.error.endsWith("psycopg.OperationalError: FATAL: sorry, too many clients already\n$ python -m worker"));
    assert.ok(!asked.error.includes("mod15.py"), "the middle of a long output stays on the laptop");
  } finally {
    await fake.close();
  }
});

test("nothing is said when there is nothing to hand over", async () => {
  const { fake, env, home } = await signedIn();
  fake.s.skills = [DATES];
  const cwd = path.join(os.tmpdir(), "shop");
  try {
    const other = await run("recall.mjs", { input: failure(cwd, { error: "docker: permission denied on the socket" }), env });
    assert.equal(other.code, 0);
    assert.equal(other.out, "", "no skill fits this error");
    for (const input of [failure(cwd, { tool_name: "Edit" }), failure(cwd, { is_interrupt: true }), failure(cwd, { error: "" })]) {
      const r = await run("recall.mjs", { input, env });
      assert.equal(r.code, 0);
      assert.equal(r.out, "");
    }
    assert.equal(fake.s.matched.length, 1, "only the real failure of a command was asked about");
    fake.s.skills = null;   // a Geniffy from before skills
    const older = await run("recall.mjs", { input: failure(cwd), env });
    assert.equal(older.code, 0);
    assert.equal(older.out, "");
    fs.rmSync(path.join(home, "credentials.json"));
    const out = await run("recall.mjs", { input: failure(cwd), env });
    assert.equal(out.code, 0);
    assert.equal(out.out, "", "signed out: quiet, and nothing is sent");
  } finally {
    await fake.close();
  }
});

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "geniffy-repo-"));
  const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  git("init", "-q");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  fs.mkdirSync(path.join(dir, "src"));
  fs.writeFileSync(path.join(dir, "src", "dates.ts"), "export const today = () => clock.today();\n");
  fs.writeFileSync(path.join(dir, ".gitignore"), "dist/\n");
  git("add", ".");
  git("commit", "-q", "-m", "first");
  return dir;
}

test("at session start a skill whose file or name is gone is set aside before the briefing", async () => {
  const { fake, env } = await signedIn();
  const dir = repo();
  const gone = { id: 10, card: "Skill: b", review: "live", mentions: { files: ["src/billing.ts"], commands: [], symbols: [] } };
  const renamed = { id: 11, card: "Skill: c", review: "live", mentions: { files: [], commands: [], symbols: ["invoiceTotal()"] } };
  const back = { id: 12, card: "Skill: d", review: "parked", mentions: { files: ["src/dates.ts"], commands: [], symbols: [] } };
  const unsure = { id: 13, card: "Skill: e", review: "live", mentions: {
    files: ["~/.bashrc", "C:\\Users\\someone\\app.ts", "/etc/hosts", "dist/app.js", "src/dates.ts:12"],
    commands: ["some-tool-not-installed --flag"], symbols: ["ECONNREFUSED", "MSYS_NO_PATHCONV", "clock.today()"] } };
  fake.s.skills = [DATES, gone, renamed, back, unsure];
  fake.s.briefing = { briefing: "Where things stand on shop:\n- Status: date tests pass", now: [{}] };
  try {
    const r = await run("session-start.mjs", { input: { session_id: "s2", cwd: dir }, env });
    assert.equal(r.code, 0, r.err);
    assert.equal(fake.s.listed[0].project, path.basename(dir));
    const byId = Object.fromEntries(fake.s.checked.map((c) => [c.id, c]));
    assert.deepEqual(byId[10], { id: 10, ok: false, missing: ["src/billing.ts"] });
    assert.deepEqual(byId[11], { id: 11, ok: false, missing: ["invoiceTotal()"] });
    assert.deepEqual(byId[12], { id: 12, ok: true, missing: [] }, "found again: live again");
    assert.equal(byId[9], undefined, "live with everything there: no call");
    assert.equal(byId[13], undefined, "error codes, settings, other computers' paths and ignored files say nothing");
    assert.ok(JSON.parse(r.out).hookSpecificOutput.additionalContext.includes("date tests pass"), "then the briefing");
  } finally {
    await fake.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("outside a git repository, or with a Geniffy from before skills, the session starts as before", async () => {
  const { fake, env } = await signedIn();
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), "geniffy-plain-"));
  fake.s.briefing = { briefing: "Where things stand:\n- Status: fine", now: [{}] };
  try {
    fake.s.skills = [DATES];
    const outside = await run("session-start.mjs", { input: { session_id: "s3", cwd: plain }, env });
    assert.equal(outside.code, 0, outside.err);
    assert.equal(fake.s.listed.length, 0, "no repository: nothing to check against");
    const dir = repo();
    fake.s.skills = null;
    const older = await run("session-start.mjs", { input: { session_id: "s4", cwd: dir }, env });
    assert.equal(older.code, 0, older.err);
    assert.ok(JSON.parse(older.out).hookSpecificOutput.additionalContext.includes("Status: fine"));
    fs.rmSync(dir, { recursive: true, force: true });
  } finally {
    await fake.close();
    fs.rmSync(plain, { recursive: true, force: true });
  }
});
