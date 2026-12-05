// Attempts in Claude Code (0.5, Geniffy 3.10): a fix an earlier session tried that did not work comes beside the fix
// that did when the same error appears; at session start the project's attempts are checked against the code and the
// live ones kept as ids and commands only; the same command about to run again is warned about once a session and
// never stopped; and in a folder Claude Code was never told to trust, nothing is saved or recalled unless a key was
// given on purpose. Also: a long output keeps its error lines, and commands are compared the way Geniffy compares them.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { startFake } from "./fake-geniffy.mjs";
import { clipOutput } from "../plugin/scripts/lib.mjs";
import { commandKey, commandKeys, isCheck, sameCommand } from "../plugin/scripts/skills.mjs";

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
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "geniffy-cc-a-"));
  const env = { ...process.env, GENIFFY_API_URL: fake.base, GENIFFY_PLUGIN_HOME: home, GENIFFY_NO_BROWSER: "1",
                CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_REMOTE: "", GENIFFY_API_KEY: "" };
  const access = "gnf_at_test";
  fake.s.access.set(access, { exp: Date.now() + 3600_000, family: "f" });
  fs.writeFileSync(path.join(home, "credentials.json"), JSON.stringify({
    access_token: access, refresh_token: "gnf_rt_test", client_id: "c", expires_at: Date.now() + 3600_000,
    scope: "memory:read memory:write" }));
  return { fake, home, env };
}

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shipments-"));
  const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  git("init", "-q");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  fs.mkdirSync(path.join(dir, "tests", "fixtures"), { recursive: true });
  fs.writeFileSync(path.join(dir, "manage.py"), "print('migrate')\n");
  fs.writeFileSync(path.join(dir, "tests", "fixtures", "sample.db"), "db");
  git("add", ".");
  git("commit", "-q", "-m", "first");
  return dir;
}

const LINE = "- Ran python manage.py migrate to fix the failing tests (for: tests failing with SchemaMismatch). What happened: " +
  "migrate upgraded data/dev.db, but the tests still failed. Why it did not work: migrate only upgrades data/dev.db; " +
  "the tests copy tests/fixtures/sample.db. What worked instead: python tools/make_fixture.py.";
const MIGRATE = { id: 21, review: "live", only: "SchemaMismatch", line: LINE,
                  statement: "Ran python manage.py migrate to fix the failing tests",
                  mentions: { files: ["tests/fixtures/sample.db"], commands: ["python manage.py migrate 2>&1 | tail -30"],
                              symbols: [], errors: ["E app.db.SchemaMismatch: schema version mismatch"] } };
const GONE = { id: 22, review: "live", line: "- Ran python tools/old_seed.py. Why it did not work: it seeds the old schema.",
               mentions: { files: ["tools/old_seed.py"], commands: ["python tools/old_seed.py"], symbols: [] } };
const CARD = "Skill: When the schema version goes up, rebuild the test fixture\nSteps:\n1. Run python tools/make_fixture.py";
const FIXTURE = { id: 9, review: "live", only: "SchemaMismatch", card: CARD,
                  mentions: { files: [], commands: ["python tools/make_fixture.py"], symbols: [] } };
const CUT = "ERROR tests/test_store.py::test_get_shipment - app.db.SchemaMismatch: schema ...\n4 errors in 0.15s";

const failure = (cwd, extra = {}) => ({ hook_event_name: "PostToolUseFailure", session_id: "s1", cwd, tool_name: "Bash",
                                        tool_use_id: "t1", tool_input: { command: "python -m pytest -q" }, error: CUT, ...extra });
const before = (cwd, command, session = "s1") => ({ hook_event_name: "PreToolUse", session_id: session, cwd, tool_name: "Bash",
                                                     tool_use_id: `p-${command.length}`, tool_input: { command } });

// ----------------------------------------------------------------------------- at the error
test("a failed command gets what was tried before and did not work, beside the fix that did", async () => {
  const { fake, env } = await signedIn();
  fake.s.skills = [FIXTURE];
  fake.s.attempts = [MIGRATE];
  try {
    const r = await run("recall.mjs", { input: failure(path.join(os.tmpdir(), "shipments")), env });
    assert.equal(r.code, 0, r.err);
    const out = JSON.parse(r.out);
    const said = out.hookSpecificOutput.additionalContext;
    assert.ok(said.includes(CARD), "the fix that worked");
    assert.ok(said.includes("Tried before on this project for an error like this one, and it did not work:\n" + LINE));
    assert.equal(out.systemMessage, "Geniffy found a proven fix for this error, and what did not work.");
    fake.s.skills = [];
    const alone = JSON.parse((await run("recall.mjs", { input: failure(path.join(os.tmpdir(), "shipments"), { tool_use_id: "t9" }), env })).out);
    assert.ok(alone.hookSpecificOutput.additionalContext.startsWith("Geniffy: Tried before on this project"));
    assert.equal(alone.systemMessage, "Geniffy: a fix for an error like this was tried before here and did not work.");
  } finally {
    await fake.close();
  }
});

// ----------------------------------------------------------------------------- the warning before it runs again
test("at session start the attempts are checked and kept; the same command is warned about once and never stopped", async () => {
  const { fake, env, home } = await signedIn();
  const dir = repo();
  fake.s.skills = [];
  fake.s.attempts = [MIGRATE, GONE];
  fake.s.briefing = { briefing: "Where things stand on shipments:\n- Status: tests fail", now: [{}] };
  try {
    const start = await run("session-start.mjs", { input: { session_id: "s1", cwd: dir }, env });
    assert.equal(start.code, 0, start.err);
    assert.deepEqual(fake.s.checked, [{ id: 22, ok: false, missing: ["tools/old_seed.py"] }], "a file it names is gone");
    const kept = JSON.parse(fs.readFileSync(path.join(home, "attempts", `${path.basename(dir)}.json`), "utf8"));
    assert.deepEqual(kept.attempts, [{ id: 21, commands: ["python manage.py migrate"] }], "ids and commands, never words");
    assert.ok(!JSON.stringify(kept).includes("did not work"));

    const warned = await run("pretool.mjs", { input: before(dir, "cd . && python3 manage.py migrate --noinput 2>&1 | tail -5"), env });
    assert.equal(warned.code, 0, warned.err);
    const out = JSON.parse(warned.out);
    assert.equal(out.hookSpecificOutput.hookEventName, "PreToolUse");
    assert.ok(out.hookSpecificOutput.additionalContext.includes(LINE));
    assert.equal(out.hookSpecificOutput.permissionDecision, undefined, "never allows, asks or denies: the command runs as before");
    assert.equal(out.systemMessage, `Geniffy: this was tried before on ${path.basename(dir)} and did not work.`);

    const again = await run("pretool.mjs", { input: before(dir, "python manage.py migrate"), env });
    assert.equal(again.out, "", "once a session");
    const next = await run("pretool.mjs", { input: before(dir, "python manage.py migrate", "s2"), env });
    assert.ok(JSON.parse(next.out).hookSpecificOutput.additionalContext.includes(LINE), "a new session is told again");
    for (const command of ["python -m pytest -q", "python manage.py runserver", "git status", "python tools/old_seed.py"]) {
      const quiet = await run("pretool.mjs", { input: before(dir, command, "s3"), env });
      assert.equal(quiet.code, 0);
      assert.equal(quiet.out, "", `${command}: nothing to say`);
    }
    // 0.5.1: the command on a later line of a script, as Claude ran it on live Geniffy (5 Dec)
    const script = "export SHIPMENTS_DB=\"$(mktemp -d)/t.db\"\npython - <<'EOF'\nimport sqlite3\nEOF\npython manage.py migrate && python -m pytest -q";
    const inScript = await run("pretool.mjs", { input: before(dir, script, "s4"), env });
    assert.ok(JSON.parse(inScript.out).hookSpecificOutput.additionalContext.includes(LINE), "found on the script's third line");
  } finally {
    await fake.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a command is compared by what it runs, as Geniffy compares it", () => {
  assert.equal(commandKey("FOO=1 cd app && python3 manage.py migrate --noinput 2>&1 | tail -30"), "python manage.py migrate --noinput");
  assert.ok(sameCommand("python manage.py migrate", "./manage.py migrate --noinput"));
  assert.ok(!sameCommand("python manage.py migrate", "python manage.py runserver"));
  assert.ok(!sameCommand("npm ci", "npm install"));
  assert.ok(isCheck("python -m pytest -q | tail -8") && isCheck("git status --short") && !isCheck("npm ci"));
  // every command of a line counts: a fix run with its test is not a check, and a script's later lines are read
  assert.ok(!isCheck("python tools/make_fixture.py && python -m pytest -q") && isCheck("git status; ls"));
  assert.deepEqual(commandKeys("cd app\nexport X=1\npython manage.py migrate 2>&1 | tail -3\npytest -q"),
                   ["python manage.py migrate", "pytest -q"]);
  assert.ok(sameCommand("python - <<'EOF'\nprint(1)\nEOF\npython manage.py migrate", "python manage.py migrate"));
});

// ----------------------------------------------------------------------------- trust
test("in a folder Claude Code was never told to trust, nothing is saved or recalled, unless a key was given", async () => {
  const { fake, env, home } = await signedIn();
  const dir = repo();
  fake.s.skills = [FIXTURE];
  fake.s.attempts = [MIGRATE];
  fake.s.briefing = { briefing: "Where things stand:\n- Status: fine", now: [{}] };
  const settings = (trustedDirs) => fs.writeFileSync(path.join(home, ".claude.json"), JSON.stringify({
    projects: Object.fromEntries(trustedDirs.map((d) => [d, { hasTrustDialogAccepted: true }])) }));
  const transcript = path.join(home, "t.jsonl");
  fs.writeFileSync(transcript, [
    { type: "user", message: { role: "user", content: "The deploy runs only on Fridays, remember that." }, timestamp: "2026-12-05T10:00:00Z" },
    { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Noted: deploys run on Fridays." }] },
      timestamp: "2026-12-05T10:00:05Z" },
  ].map((l) => JSON.stringify(l)).join("\n") + "\n");
  try {
    settings([path.join(os.tmpdir(), "somewhere-else")]);
    const start = await run("session-start.mjs", { input: { session_id: "u1", cwd: dir }, env });
    assert.ok(JSON.parse(start.out).hookSpecificOutput.additionalContext.startsWith("Geniffy memory is off in this folder"));
    assert.equal(fake.s.briefed.length + fake.s.listed.length, 0, "nothing was asked");
    await run("capture.mjs", { input: { session_id: "u1", transcript_path: transcript, cwd: dir }, env });
    assert.equal(fake.s.remembered.length, 0, "nothing was saved");
    assert.equal((await run("recall.mjs", { input: failure(dir), env })).out, "");
    assert.equal((await run("pretool.mjs", { input: before(dir, "python manage.py migrate"), env })).out, "");
    assert.equal(fake.s.matched.length, 0);

    // the folder, or one above it, trusted: Geniffy works as before (Claude Code keeps either form of a path)
    settings([path.dirname(dir).split(path.sep).join("/")]);
    const trustedStart = await run("session-start.mjs", { input: { session_id: "u2", cwd: dir }, env });
    assert.ok(JSON.parse(trustedStart.out).hookSpecificOutput.additionalContext.includes("Status: fine"));
    // a cloud session, or a key given on purpose, is trusted wherever it runs
    settings([]);
    const cloud = await run("recall.mjs", { input: failure(dir), env: { ...env, CLAUDE_CODE_REMOTE: "true" } });
    assert.ok(JSON.parse(cloud.out).hookSpecificOutput.additionalContext.includes(CARD));
  } finally {
    await fake.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ----------------------------------------------------------------------------- what is saved of a long output
test("a long output keeps the lines between its start and end that say which error it was", () => {
  const out = "collected 40 items\n" + "tests/test_a.py ....\n".repeat(80) +
    "E   app.db.SchemaMismatch: schema version mismatch (db=3, code=4)\n" + "x".repeat(3000) + "\n4 errors in 0.2s";
  const kept = clipOutput(out, 2000);
  assert.ok(kept.includes("E   app.db.SchemaMismatch: schema version mismatch (db=3, code=4)"));
  assert.ok(kept.startsWith("collected 40 items") && kept.endsWith("4 errors in 0.2s") && kept.length < 2200);
  assert.ok(clipOutput("ok\n".repeat(2000), 2000).includes("characters cut …]"), "no error in it: cut as before");
});
