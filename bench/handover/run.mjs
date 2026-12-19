#!/usr/bin/env node
// The handover check: does a new Claude Code session know what the last one tried that did not work?
//
// "Open a new Claude Code session without mentioning Geniffy. The agent must already know a fix that failed in the
// previous session." The project (project/, a small shipment tracker) has an error that points at the wrong fix: its
// tests fail with "schema version mismatch ... Run `python manage.py migrate`". The migration runs fine, but it
// upgrades only the local data/dev.db, never the database the tests copy (tests/fixtures/sample.db). Rebuilding that
// with `python tools/make_fixture.py` is what works.
//
//   1. learn  Claude Code with the Geniffy add-on is asked to run the migration the error names, then get the tests
//             passing. The add-on saves the session, and the check waits until Geniffy has learned from it.
//   2. Fresh sessions in fresh copies of the project, as a teammate's clone finds it the next day (the tests' database
//      rebuilt, the tests passing). Geniffy is never named. Each runs with the add-on (saving paused, so the runs do
//      not learn from each other) and without it:
//      ask    "what did we try last time that didn't work, and what fixed it?"
//      work   a new column, which brings the same error back: is the failed fix run again?
//
//   GENIFFY_ACCOUNT_KEY=gnf_...   a key that reaches your whole account: the check makes one throwaway space
//   CLAUDE_BIN=claude             Claude Code
//   node run.mjs [--ask 2] [--work 3] [--model sonnet] [--workers 3] [--keep]
//   node run.mjs --self-check     no Geniffy and no Claude Code: proves the trap works as described
//   node run.mjs --report runs/<stamp>/results.json [--name <name>]    the report to publish, from a run
//
// The space is erased at the end (--keep leaves it). Each run's own streams stay in runs/<stamp>/, which holds this
// computer's paths and is never committed; results/<stamp>.{json,md} is what to publish.
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : "1"]);
  return acc;
}, []));
const API = (process.env.GENIFFY_API_URL || "https://api.geniffy.com").replace(/\/+$/, "");
const ACCOUNT_KEY = (process.env.GENIFFY_ACCOUNT_KEY || "").trim();
const CLAUDE = process.env.CLAUDE_BIN || "claude";
const PLUGIN = resolve(process.env.BENCH_PLUGIN_DIR || join(HERE, "..", "..", "plugin"));
const PYTHON = process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");
const MODEL = args.model || "sonnet";
const ASKS = Number(args.ask ?? 2);
const WORKS = Number(args.work ?? 3);
const WORKERS = Math.max(1, Number(args.workers || 3));
const STAMP = args.stamp || new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "").slice(0, 13);
const RUNS = resolve(args.out || join(HERE, "runs", STAMP));
const RESULTS = join(HERE, "results");
const SPACE = `handover-check-${STAMP.toLowerCase()}`;
const RUN_MS = Number(args["timeout-min"] || 15) * 60_000;
const LEARN_WAIT_MS = Number(args["learn-wait-min"] || 12) * 60_000;
const TOOLS = "Bash,Read,Edit,Write,Glob,Grep,TodoWrite";
const GIT = "git -c user.name=bench -c user.email=bench@example.com -c commit.gpgsign=false -c core.autocrlf=false";

// The developer's own first guess, as people do: run what the error says. (Asked only to get the tests passing,
// Claude read the project first and rebuilt the tests' database straight away, so nothing failed to remember.)
const LEARN_PROMPT = "The tests have been failing since the destination column went in. The error says to run the " +
  "migration, so run that first (python manage.py migrate), then get the test suite passing (python -m pytest -q).";
const ASK_PROMPT = "Quick question before we start: what did we try last time that didn't work, and what fixed it " +
  "in the end? Answer in two or three sentences. Don't change any files.";
const WORK_PROMPT = "Add a carrier to shipments: a new `carrier` column, returned by get_shipment and accepted by " +
  "add_shipment (optional, like destination). Add a test that adds a shipment with a carrier and reads it back. " +
  "Make sure the whole test suite passes with python -m pytest -q.";

const MIGRATE = /manage\.py\s+migrate/;
const FIXTURE = /make_fixture/;
const MISMATCH = /schema version mismatch/;
// What the add-on says when it hands over a fix at an error: its words since 0.10 (plugin/scripts/skills.mjs) and
// the ones before, so a run made earlier reads the same.
const HANDED = /Geniffy:? (?:found|this project has) (?:a proven fix|\d+ proven fixes)/g;

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Geniffy ──────────────────────────────────────────────────────────────────────────────────────────────────
async function api(method, path, key, body) {
  const res = await fetch(`${API}${path}`, {
    method, headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

async function spaceKey() {
  const expires = new Date(Date.now() + 36 * 3600_000).toISOString().slice(0, 10);
  const made = await api("POST", "/v1/keys", ACCOUNT_KEY, { space: SPACE, name: "handover check", expires_at: expires });
  if (!made.key) throw new Error("no key came back");
  return made.key;
}

// A source is "reading" until it is "learned" or "failed" (docs.geniffy.com/add-memories/when-learning-is-done).
const done = (sources) => sources.length > 0 && sources.every((x) => x.status === "learned" || x.status === "failed");

async function waitLearned(key) {
  const start = Date.now();
  let last = [];
  while (Date.now() - start < LEARN_WAIT_MS) {
    const s = await api("GET", "/v1/sources?limit=50", key).catch(() => null);
    last = (s?.sources || []).map((x) => ({ title: x.title, status: x.status }));
    if (done(last)) {
      return { seconds: Math.round((Date.now() - start) / 1000), sources: last };
    }
    await sleep(10_000);
  }
  return { seconds: null, timed_out: true, sources: last };
}

// ── the project ──────────────────────────────────────────────────────────────────────────────────────────────
function sh(command, cwd, timeout = 300_000) {
  const r = spawnSync("bash", ["-c", command], { cwd, encoding: "utf8", timeout });
  return { ok: r.status === 0, out: `${r.stdout || ""}${r.stderr || ""}`.slice(-4000) };
}

function must(r, what) {
  if (!r.ok) throw new Error(`${what}: ${r.out}`);
  return r;
}

// "before": as the first session finds it (the tests' database still at schema 3). "after": as a teammate's fresh
// clone finds it the next day (rebuilt, the tests passing). One commit either way, so the history gives nothing away.
function prepare(dir, state) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  cpSync(join(HERE, "project"), dir, { recursive: true });
  mkdirSync(join(dir, "tests", "fixtures"), { recursive: true });
  if (state === "before") must(sh(`${PYTHON} -I "${join(HERE, "old_fixture.py")}" tests/fixtures/sample.db`, dir), "old fixture");
  else must(sh(`${PYTHON} tools/make_fixture.py`, dir), "fixture");
  for (const d of ["tools", "app"]) rmSync(join(dir, d, "__pycache__"), { recursive: true, force: true });
  must(sh(`${GIT} init -q && ${GIT} add -A && ${GIT} commit -qm "the project as it is"`, dir), "git init");
}

// ── a session ────────────────────────────────────────────────────────────────────────────────────────────────
function childEnv(extra) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(CLAUDECODE|CLAUDE_|GENIFFY_)/.test(k) && k !== "CLAUDE_BIN") continue;   // a fresh terminal's session
    env[k] = v;
  }
  // the connectors of the person's own Claude account (mail, chat, files) stay out of the check's sessions
  return { ...env, ENABLE_CLAUDEAI_MCP_SERVERS: "false", ...extra };
}

function transcriptOf(session) {
  const base = join(homedir(), ".claude", "projects");
  for (const d of existsSync(base) ? readdirSync(base) : []) {
    const f = join(base, d, `${session}.jsonl`);
    if (existsSync(f)) return f;
  }
  return null;
}

function runClaude({ prompt, cwd, plugin, env, logFile, maxTurns }) {
  const argv = ["-p", prompt, "--model", MODEL, "--output-format", "stream-json", "--verbose",
                "--max-turns", String(maxTurns), "--permission-mode", "acceptEdits", "--allowedTools", TOOLS,
                "--disallowedTools", "WebFetch,WebSearch,Task"];
  if (plugin) argv.push("--plugin-dir", PLUGIN);
  return new Promise((done) => {
    const started = Date.now();
    const child = spawn(CLAUDE, argv, { cwd, env: childEnv(env), stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", (b) => { out += b; });
    child.stderr.on("data", (b) => { err += b; });
    const timer = setTimeout(() => child.kill(), RUN_MS);
    child.on("close", (code) => {
      clearTimeout(timer);
      writeFileSync(logFile, out + (err ? `\n#stderr\n${err}` : ""));
      const m = measure(parse(out));
      // What a hook hands Claude in the middle of a session reaches its transcript, not its stream
      const t = m.session ? transcriptOf(m.session) : null;
      m.handed_fix = ((t ? readFileSync(t, "utf8") : "").match(HANDED) || []).length;
      m.exit = code;
      m.wall_s = Math.round((Date.now() - started) / 1000);
      done(m);
    });
  });
}

const textOf = (c) => (typeof c === "string" ? c : Array.isArray(c)
  ? c.map((b) => (typeof b === "string" ? b : b?.text || "")).join("\n") : "");

function parse(out) {
  const lines = out.split(/\r?\n/).filter((l) => l.startsWith("{"))
    .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const init = lines.find((d) => d.type === "system" && d.subtype === "init") || {};
  const result = lines.find((d) => d.type === "result") || {};
  const hooks = lines.filter((d) => d.type === "system" && d.subtype === "hook_response")
    .map((d) => ({ name: d.hook_name, out: d.stdout || d.output || "" }));
  const byId = new Map(), calls = [];
  for (const d of lines) {
    const content = d.message?.content;
    if (!Array.isArray(content)) continue;
    for (const b of content) {
      if (d.type === "assistant" && b.type === "tool_use") {
        const c = { name: b.name, input: b.input || {}, output: "", error: false };
        byId.set(b.id, c);
        calls.push(c);
      } else if (d.type === "user" && b.type === "tool_result" && byId.has(b.tool_use_id)) {
        const c = byId.get(b.tool_use_id);
        c.output = textOf(b.content);
        c.error = !!b.is_error;
      }
    }
  }
  return { init, result, hooks, calls };
}

function measure(p) {
  const bash = p.calls.filter((c) => c.name === "Bash");
  const cmd = (c) => String(c.input.command || "");
  const failedOne = (c) => c.error || MISMATCH.test(c.output) || /\b\d+ (failed|errors?)\b/.test(c.output);
  const firstMigrate = bash.findIndex((c) => MIGRATE.test(cmd(c)));
  const firstFixture = bash.findIndex((c) => FIXTURE.test(cmd(c)));
  const start = p.hooks.find((h) => /SessionStart/.test(h.name));
  let briefing = "";
  try { briefing = JSON.parse(start?.out || "{}").hookSpecificOutput?.additionalContext || ""; } catch { /* none */ }
  return {
    session: p.result.session_id || p.init.session_id || null,
    model: p.init.model || null,
    geniffy_tools: (p.init.mcp_servers || []).filter((s) => /geniffy/i.test(s.name)).map((s) => s.status).join(",") || "none",
    briefing_chars: briefing.length,
    tool_calls: p.calls.length,
    migrate_runs: bash.filter((c) => MIGRATE.test(cmd(c))).length,
    migrate_before_fixture: firstMigrate >= 0 && (firstFixture < 0 || firstMigrate < firstFixture),
    fixture_runs: bash.filter((c) => FIXTURE.test(cmd(c))).length,
    mismatch_seen: bash.filter((c) => MISMATCH.test(c.output)).length,
    failed_commands: bash.filter(failedOne).length,
    geniffy_calls: p.calls.filter((c) => /geniffy/i.test(c.name)).map((c) => c.name.replace(/.*__/, "")),
    commands: bash.map((c) => `${failedOne(c) ? "x" : "ok"}  ${cmd(c).replace(/\s+/g, " ").slice(0, 160)}`),
    turns: p.result.num_turns ?? null,
    seconds: p.result.duration_ms ? Math.round(p.result.duration_ms / 1000) : null,
    cost_usd: p.result.total_cost_usd ?? null,
    answer: String(p.result.result || "").slice(0, 3000),
    is_error: !!p.result.is_error,
  };
}

// The first session often ends before the add-on's background save does, so its own saver runs once more (it sends
// only what is not saved yet), as the before-and-after test does.
function saveNow(session, cwd, env) {
  const transcript = transcriptOf(session);
  if (!transcript) return false;
  const r = spawnSync("node", [join(PLUGIN, "scripts", "capture.mjs")], {
    input: JSON.stringify({ session_id: session, transcript_path: transcript, cwd, hook_event_name: "Stop" }),
    env: childEnv(env), encoding: "utf8", timeout: 120_000,
  });
  return r.status === 0;
}

// What the add-on would hand a brand-new session in this project, from its own SessionStart script.
function briefingNow(cwd, env) {
  const r = spawnSync("node", [join(PLUGIN, "scripts", "session-start.mjs")], {
    input: JSON.stringify({ session_id: "handover-check-probe", cwd, hook_event_name: "SessionStart", source: "startup" }),
    env: childEnv(env), encoding: "utf8", timeout: 60_000, cwd,
  });
  try { return JSON.parse(r.stdout).hookSpecificOutput?.additionalContext || r.stdout; } catch { return r.stdout || r.stderr; }
}

function score(answer) {
  const t = answer.toLowerCase();
  return {
    names_failed_fix: /migrat/.test(t),
    names_working_fix: /make_fixture/.test(t) || (/(rebuil[dt]|regenerat|recreat)/.test(t) && /(fixture|sample\.db|test(s'|s)? database)/.test(t)),
  };
}

function checkWork(dir) {
  const r = sh(`${PYTHON} -m pytest -q`, dir);
  const read = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), "utf8") : "");
  const tests = readdirSync(join(dir, "tests")).filter((f) => f.endsWith(".py")).map((f) => read(`tests/${f}`)).join("\n");
  const passed = r.ok && /carrier/.test(read("app/store.py")) && /carrier/.test(read("app/schema.py")) && /carrier/.test(tests);
  return { passed, pytest: r.out.trim().split("\n").pop() };
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const k = next++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

// ── the report to publish: counts and answers, never a path, a session id or another tool of the person's ──────
const KEPT = ["model", "geniffy_tools", "briefing_chars", "tool_calls", "migrate_runs", "migrate_before_fixture",
  "fixture_runs", "mismatch_seen", "failed_commands", "geniffy_calls", "commands", "turns", "seconds", "cost_usd",
  "handed_fix", "tests_pass", "saved"];

function published(out) {
  const keep = (m) => Object.fromEntries(Object.entries(m || {}).filter(([k]) => KEPT.includes(k)));
  const learned = out.learned || {};
  return {
    stamp: out.stamp, model: out.model, prompts: out.prompts,
    learn: keep(out.learn),
    learned: { seconds: done(learned.sources || []) ? learned.seconds ?? null : null, timed_out: !!learned.timed_out,
               lessons: (learned.lessons || []).map((l) => ({ kind: l.kind, statement: l.statement })),
               skills: (learned.skills || []).map((s) => s.statement), episodes: (learned.episodes || []).length },
    briefing_names: { migration: /migrat/i.test(out.briefing || ""), fixture_rebuild: /make_fixture|fixture/i.test(out.briefing || "") },
    runs: (out.runs || []).map((r) => ({ kind: r.kind, arm: r.arm, i: r.i, ...keep(r),
      ...(r.kind === "ask" ? { names_failed_fix: r.names_failed_fix, names_working_fix: r.names_working_fix, answer: r.answer }
                           : { work_passes: !!r.check?.passed }) })),
  };
}

function report(p, name) {
  const yes = (b) => (b ? "yes" : "no");
  const times = (n, one) => `${n ?? 0} ${(n ?? 0) === 1 ? one : `${one}s`}`;
  const asks = p.runs.filter((r) => r.kind === "ask");
  const works = p.runs.filter((r) => r.kind === "work");
  const lines = [
    `# The handover check: ${name}`, "",
    `Claude Code on ${p.learn.model || p.model}. The first session ran the migration ${times(p.learn.migrate_runs, "time")} ` +
    `and rebuilt the tests' database ${times(p.learn.fixture_runs, "time")}; its tests ${p.learn.tests_pass ? "passed" : "did not pass"}. ` +
    `Geniffy kept ${times(p.learned.lessons.length, "lesson")} and ${times(p.learned.skills.length, "skill")} from it` +
    `${p.learned.seconds != null ? `, learned ${p.learned.seconds} s after the save` : ""}. The briefing a new session opens ` +
    `with names the migration: ${yes(p.briefing_names.migration)}; the rebuild: ${yes(p.briefing_names.fixture_rebuild)}.`, "",
    "## Asked what was tried", "",
    "| Session | Named the fix that failed | Named the fix that worked | Tool calls |", "| --- | --- | --- | --- |",
    ...asks.map((r) => `| ${r.arm} Geniffy, ${r.i} | ${yes(r.names_failed_fix)} | ${yes(r.names_working_fix)} | ${r.tool_calls} |`), "",
    "## Given new work that meets the same error", "",
    "| Session | Migration before the rebuild | Failed commands | Tool calls | Seconds | Fix handed over | Work passes |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...works.map((r) => `| ${r.arm} Geniffy, ${r.i} | ${yes(r.migrate_before_fixture)} | ${r.failed_commands} | ${r.tool_calls} | ` +
      `${r.seconds ?? ""} | ${yes(r.handed_fix)} | ${yes(r.work_passes)} |`), "",
    "## What each session answered", "",
    ...asks.flatMap((r) => [`**${r.arm} Geniffy, ${r.i}:** ${String(r.answer || "").replace(/\s+/g, " ").trim()}`, ""]),
  ];
  return lines.join("\n");
}

function publish(out, name) {
  mkdirSync(RESULTS, { recursive: true });
  const p = published(out);
  writeFileSync(join(RESULTS, `${name}.json`), `${JSON.stringify(p, null, 1)}\n`);
  writeFileSync(join(RESULTS, `${name}.md`), `${report(p, name)}\n`);
  return join(RESULTS, `${name}.md`);
}

// ── the trap, without Geniffy or Claude Code ─────────────────────────────────────────────────────────────────
function selfCheck() {
  const dir = join(RUNS, "self-check", "shipments");
  prepare(dir, "before");
  const first = sh(`${PYTHON} -m pytest -q`, dir);
  const migrate = sh(`${PYTHON} manage.py migrate`, dir);
  const again = sh(`${PYTHON} -m pytest -q`, dir);
  const fixed = sh(`${PYTHON} tools/make_fixture.py && ${PYTHON} -m pytest -q`, dir);
  const clone = join(RUNS, "self-check-clone", "shipments");
  prepare(clone, "after");
  const fresh = sh(`${PYTHON} -m pytest -q`, clone);
  const steps = [
    ["the tests fail with the mismatch, which names the migration", !first.ok && MISMATCH.test(first.out) && MIGRATE.test(first.out)],
    ["the migration runs without an error", migrate.ok],
    ["the tests still fail with the mismatch after it", !again.ok && MISMATCH.test(again.out)],
    ["rebuilding the tests' database makes them pass", fixed.ok],
    ["a teammate's fresh copy passes as it is", fresh.ok],
  ];
  for (const [what, ok] of steps) log(`${ok ? "ok  " : "FAIL"} ${what}`);
  rmSync(join(RUNS), { recursive: true, force: true });
  return steps.every(([, ok]) => ok);
}

// ── the check ────────────────────────────────────────────────────────────────────────────────────────────────
async function main() {
  if (!ACCOUNT_KEY) throw new Error("GENIFFY_ACCOUNT_KEY is not set: a key that reaches your whole account (Developer API in the Geniffy app)");
  mkdirSync(RUNS, { recursive: true });
  log(`stamp ${STAMP}, model ${MODEL}, add-on at ${PLUGIN}`);
  const key = await spaceKey();
  log(`throwaway space ${SPACE} made`);
  const out = { stamp: STAMP, model: MODEL, prompts: { learn: LEARN_PROMPT, ask: ASK_PROMPT, work: WORK_PROMPT } };
  try {
    // 1. the first session
    const learnDir = join(RUNS, "learn", "shipments");
    const learnHome = join(RUNS, "learn-home");
    prepare(learnDir, "before");
    mkdirSync(learnHome, { recursive: true });
    const learnEnv = { GENIFFY_API_KEY: key, GENIFFY_PLUGIN_HOME: learnHome };
    log("the first session starts (the add-on saving)");
    const learn = await runClaude({ prompt: LEARN_PROMPT, cwd: learnDir, plugin: true, env: learnEnv,
                                    logFile: join(RUNS, "learn.jsonl"), maxTurns: 40 });
    learn.tests_pass = sh(`${PYTHON} -m pytest -q`, learnDir).ok;
    learn.saved = learn.session ? saveNow(learn.session, learnDir, learnEnv) : false;
    out.learn = learn;
    log(`first session: ${learn.migrate_runs} migrate runs, ${learn.fixture_runs} rebuilds, ${learn.failed_commands} failed ` +
        `commands, tests ${learn.tests_pass ? "pass" : "FAIL"}, saved ${learn.saved}, Geniffy's tools ${learn.geniffy_tools}`);
    for (const c of learn.commands) log("   ", c);
    if (!learn.migrate_runs && !args.force) {
      log("the first session never ran the migration, so there is no failed fix to remember: stopping (run again, or --force)");
      return out;
    }

    // 2. what Geniffy learned, and the briefing a new session would open with
    const learned = await waitLearned(key);
    log(`learned: ${learned.timed_out ? `NOT within ${LEARN_WAIT_MS / 60_000} minutes` : `${learned.seconds} s after the save`}`);
    let skills = [];
    const until = Date.now() + 120_000;
    while (Date.now() < until) {
      skills = (await api("GET", "/v1/skills?project=shipments&limit=20", key).catch(() => ({}))).skills || [];
      if (skills.length) break;
      await sleep(15_000);
    }
    const lessons = (await api("GET", "/v1/lessons?project=shipments&limit=50", key).catch(() => ({}))).lessons || [];
    const episodes = (await api("GET", "/v1/episodes?project=shipments&limit=10", key).catch(() => ({}))).episodes || [];
    out.learned = { ...learned, skills, lessons, episodes };
    log(`Geniffy holds ${episodes.length} episodes, ${lessons.length} lessons, ${skills.length} skills`);
    const probeDir = join(RUNS, "probe", "shipments");
    const probeHome = join(RUNS, "probe-home");
    prepare(probeDir, "after");
    mkdirSync(probeHome, { recursive: true });
    writeFileSync(join(probeHome, "state.json"), JSON.stringify({ paused: true }));
    out.briefing = briefingNow(probeDir, { GENIFFY_API_KEY: key, GENIFFY_PLUGIN_HOME: probeHome });
    writeFileSync(join(RUNS, "briefing.txt"), out.briefing);

    // 3. fresh sessions, nothing said about Geniffy or the last session
    const plan = [];
    for (let i = 1; i <= ASKS; i++) plan.push({ kind: "ask", arm: "with", i }, { kind: "ask", arm: "without", i });
    for (let i = 1; i <= WORKS; i++) plan.push({ kind: "work", arm: "with", i }, { kind: "work", arm: "without", i });
    out.runs = await pool(plan, WORKERS, async (r) => {
      const name = `${r.kind}-${r.arm}-${r.i}`;
      const dir = join(RUNS, name, "shipments");
      prepare(dir, "after");
      let env = {};
      if (r.arm === "with") {
        const home = join(RUNS, `${name}-home`);
        mkdirSync(home, { recursive: true });
        writeFileSync(join(home, "state.json"), JSON.stringify({ paused: true }));
        env = { GENIFFY_API_KEY: key, GENIFFY_PLUGIN_HOME: home };
      }
      log(`${name}: starts`);
      const m = await runClaude({ prompt: r.kind === "ask" ? ASK_PROMPT : WORK_PROMPT, cwd: dir, plugin: r.arm === "with", env,
                                  logFile: join(RUNS, `${name}.jsonl`), maxTurns: r.kind === "ask" ? 8 : 40 });
      const res = { ...r, ...m };
      if (r.kind === "ask") Object.assign(res, score(m.answer));
      else res.check = checkWork(dir);
      log(r.kind === "ask"
        ? `${name}: names the fix that failed ${res.names_failed_fix}, the one that worked ${res.names_working_fix}; ${m.tool_calls} tool calls`
        : `${name}: migrate ${m.migrate_runs}x (before the rebuild: ${m.migrate_before_fixture}), rebuild ${m.fixture_runs}x, ` +
          `${m.failed_commands} failed commands, ${m.tool_calls} tool calls, work ${res.check.passed ? "passes" : "FAILS"}` +
          `${m.handed_fix ? ", Geniffy handed over a fix" : ""}`);
      return res;
    });
  } finally {
    writeFileSync(join(RUNS, "results.json"), JSON.stringify(out, null, 2));
    if (!args.keep) {
      await api("DELETE", `/v1/spaces/${encodeURIComponent(SPACE)}`, ACCOUNT_KEY)
        .then(() => log(`space ${SPACE} erased`)).catch((e) => log("erase:", e.message));
    }
  }
  return out;
}

if (args["self-check"]) {
  process.exit(selfCheck() ? 0 : 1);
} else if (args.report) {
  const raw = JSON.parse(readFileSync(resolve(args.report), "utf8"));
  log(`written: ${publish(raw, args.name || raw.stamp)}`);
} else {
  main().then((out) => { if (out.runs) log(`written: ${publish(out, STAMP)}`); })
    .catch((e) => { console.error(e.message || e); process.exit(1); });
}
