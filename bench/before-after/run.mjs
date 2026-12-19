#!/usr/bin/env node
// The before-and-after test: does Geniffy save a coding agent repeated attempts on work it has done before?
//
// Each task is a small project with a trap only that project has: a generated file missing from a fresh copy, a test
// database setting, house-rule codes, a package to build first. For each task:
//   1. learn:   Claude Code with the Geniffy add-on does a first piece of work, runs into the trap and gets past it.
//               The add-on saves the session, and the harness waits until Geniffy has learned from it.
//   2. again:   a second piece of work in the same project, which runs into the same trap, done three ways, each in
//               a fresh session:
//               without  Claude Code as it ships, in a fresh copy of the project (a new clone, a teammate, CI)
//               with     the same, plus the Geniffy add-on (saving paused, so the runs don't learn from each other)
//               own      Claude Code alone in the folder where the first session ran, with whatever memory of its own
//                        it kept there, and the files put back as they were
// Each session's failed commands, tool calls, turns, time and cost are counted from Claude Code's own stream, and
// the work is checked afterwards by the task's own commands.
//
//   GENIFFY_ACCOUNT_KEY=gnf_...  (a key that reaches your whole account: it makes one throwaway space per task)
//   CLAUDE_BIN=claude            (Claude Code)
//   node run.mjs [--tasks ledger,notes] [--repeats 3] [--model haiku] [--workers 2] [--arms without,with,own]
//
// Every space the test makes is erased at the end (--keep leaves them). Results land in results/<stamp>.{json,md}.
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readsFailed } from "../../plugin/scripts/skills.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : "1"]);
  return acc;
}, []));
const API = (process.env.GENIFFY_API_URL || "https://api.geniffy.com").replace(/\/+$/, "");
const ACCOUNT_KEY = (process.env.GENIFFY_ACCOUNT_KEY || "").trim();
const CLAUDE = process.env.CLAUDE_BIN || "claude";
const PLUGIN = resolve(process.env.BENCH_PLUGIN_DIR || join(HERE, "..", "..", "plugin"));
const TASKS = (args.tasks || readdirSync(join(HERE, "tasks")).sort().join(",")).split(",").filter(Boolean);
const ARMS = (args.arms || "without,with,own").split(",").filter(Boolean);
const REPEATS = Number(args.repeats || 3);
const MODEL = args.model || "haiku";
const WORKERS = Math.max(1, Number(args.workers || 2));
const MAX_TURNS = Number(args["max-turns"] || 40);
const RUN_MS = Number(args["timeout-min"] || 12) * 60_000;
const LEARN_WAIT_MS = Number(args["learn-wait-min"] || 8) * 60_000;
const STAMP = args.stamp || new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "").slice(0, 13);
const RUNS = resolve(args.out || join(HERE, "runs", STAMP));
const RESULTS = join(HERE, "results");
const TOOLS = "Bash,Read,Edit,Write,Glob,Grep,TodoWrite";
// What the add-on says when it hands over a fix, and when a session opens with what it recalled: its words since 0.10
// (plugin/scripts/labels.mjs, skills.mjs) and the ones before, so a run made earlier counts the same when rescored.
const HANDED = /Geniffy:? (?:found|this project has) (?:a proven fix|\d+ proven fixes)/;
const BRIEFED = /Geniffy: recalled where things stand|Geniffy: recalled \d|Geniffy briefed you/;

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

async function spaceKey(space) {
  const tomorrow = new Date(Date.now() + 36 * 3600_000).toISOString().slice(0, 10);
  const made = await api("POST", "/v1/keys", ACCOUNT_KEY, { space, name: "before-and-after test", expires_at: tomorrow });
  if (!made.key) throw new Error("no key came back");
  return made.key;
}

async function skillsOf(key, project) {
  const out = await api("GET", `/v1/skills?project=${encodeURIComponent(project)}&limit=20`, key);
  return Array.isArray(out.skills) ? out.skills : [];
}

async function lessonsOf(key, project) {
  const out = await api("GET", `/v1/lessons?project=${encodeURIComponent(project)}&limit=20`, key).catch(() => ({}));
  return Array.isArray(out.lessons) ? out.lessons : [];
}

// ── projects ─────────────────────────────────────────────────────────────────────────────────────────────────
function sh(command, cwd, env = {}, timeout = 300_000) {
  const r = spawnSync("bash", ["-c", command], { cwd, env: { ...process.env, ...env }, encoding: "utf8", timeout });
  return { ok: r.status === 0, out: `${r.stdout || ""}${r.stderr || ""}`.slice(-4000) };
}

const GIT = "git -c user.name=bench -c user.email=bench@example.com -c commit.gpgsign=false -c core.autocrlf=false";

function prepare(task, dir) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dirname(dir), { recursive: true });
  cpSync(join(HERE, "tasks", task.name, "repo"), dir, { recursive: true });
  const init = sh(`${GIT} init -q && ${GIT} add -A && ${GIT} commit -qm "the project as it is"`, dir);
  if (!init.ok) throw new Error(`git init in ${dir}: ${init.out}`);
  if (task.setup && !sh(task.setup, dir).ok) throw new Error(`setup in ${dir} failed`);
}

function reset(task, dir) {
  const r = sh(`${GIT} reset -q --hard HEAD && ${GIT} clean -qfdx`, dir);
  if (!r.ok) throw new Error(`reset ${dir}: ${r.out}`);
  if (task.setup && !sh(task.setup, dir).ok) throw new Error(`setup in ${dir} failed`);
}

// Claude Code keeps a folder per project under ~/.claude/projects, named after the project's path with every
// character that is not a letter or digit made a dash. Its own memory of that project lives in memory/ inside it.
function claudeProjectDir(cwd) {
  const base = join(homedir(), ".claude", "projects");
  const want = resolve(cwd).replace(/[^A-Za-z0-9]/g, "-").toLowerCase();
  const hit = existsSync(base) ? readdirSync(base).find((d) => d.toLowerCase() === want) : null;
  return hit ? join(base, hit) : null;
}

function transcriptOf(session) {
  const base = join(homedir(), ".claude", "projects");
  for (const d of existsSync(base) ? readdirSync(base) : []) {
    const f = join(base, d, `${session}.jsonl`);
    if (existsSync(f)) return f;
  }
  return null;
}

// ── a session ────────────────────────────────────────────────────────────────────────────────────────────────
function childEnv(extra) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(CLAUDECODE|CLAUDE_|GENIFFY_)/.test(k) && k !== "CLAUDE_BIN") continue;   // a fresh terminal's session
    env[k] = v;
  }
  return { ...env, ...extra };
}

function runClaude({ prompt, cwd, plugin, env, logFile, signature }) {
  const argv = ["-p", prompt, "--model", MODEL, "--output-format", "stream-json", "--verbose",
                "--max-turns", String(MAX_TURNS), "--permission-mode", "acceptEdits", "--allowedTools", TOOLS,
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
      const m = measure(out, signature);
      // What a hook hands Claude in the middle of a session reaches the session's transcript, not its stream: the
      // fixes Geniffy handed over are counted there.
      const transcript = m.session ? transcriptOf(m.session) : null;
      if (transcript) {
        const said = readFileSync(transcript, "utf8");
        m.geniffy_handed = (said.match(new RegExp(HANDED.source, "g")) || []).length;
      }
      done({ ...m, exit: code, wall_ms: Date.now() - started, timed_out: Date.now() - started >= RUN_MS });
    });
  });
}

// What a session did, from Claude Code's stream: each Bash command and whether it failed, every tool call, and the
// totals Claude Code reports at the end. A command whose output shows the task's trap (its own error) counts as a
// trap hit. A command failed when it ended above zero, showed the trap, or printed what reads as a failure (the same
// reading the add-on makes): a pipe such as `| tail` hides the exit code and can cut the trap's own line off, so its
// output decides. Geniffy's help shows as its own words in the stream.
const textOf = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((b) => (typeof b === "string" ? b : b?.text || "")).join("\n") : "");

function measure(stream, signature) {
  const trap = signature ? new RegExp(signature, "i") : null;
  const calls = new Map();
  const m = { commands: [], tool_calls: 0, failed_commands: 0, trap_hits: 0, turns: null, cost_usd: null, duration_ms: null,
              result: null, session: null, geniffy_handed: 0, geniffy_briefed: false };
  for (const line of stream.split("\n")) {
    if (!line.trim().startsWith("{")) continue;
    let ev;
    try { ev = JSON.parse(line); } catch { continue; }
    if (ev.session_id && !m.session) m.session = ev.session_id;
    if (HANDED.test(line)) m.geniffy_handed += 1;
    if (BRIEFED.test(line)) m.geniffy_briefed = true;
    const content = ev.message?.content;
    if (ev.type === "assistant" && Array.isArray(content)) {
      for (const c of content) {
        if (c.type !== "tool_use") continue;
        m.tool_calls += 1;
        if (c.name === "Bash") calls.set(c.id, { command: String(c.input?.command || "").slice(0, 300) });
      }
    } else if (ev.type === "user" && Array.isArray(content)) {
      for (const c of content) {
        if (c.type !== "tool_result" || !calls.has(c.tool_use_id)) continue;
        const call = calls.get(c.tool_use_id);
        const said = textOf(c.content);
        call.trap = !!trap && trap.test(said.split(String.fromCharCode(92)).join("/"));   // Windows paths read as /
        call.failed = c.is_error === true || call.trap || readsFailed(said);
        if (call.trap) m.trap_hits += 1;
        if (call.failed) m.failed_commands += 1;
        m.commands.push(call);
      }
    } else if (ev.type === "result") {
      m.turns = ev.num_turns ?? null;
      m.cost_usd = ev.total_cost_usd ?? null;
      m.duration_ms = ev.duration_ms ?? null;
      m.result = ev.subtype || null;
    }
  }
  return m;
}

function checkWork(task, kind, cwd) {
  const r = sh(task.check[kind], cwd, task.checkEnv || {});
  return { passed: r.ok, ...(r.ok ? {} : { output: r.out.slice(-1500) }) };
}

// The add-on saves each turn in a process of its own, which goes on after Claude Code has closed. The harness asks for
// the session once more (only what is not saved yet is sent) and waits until every save is done.
async function saveNow(session, cwd, env) {
  const transcript = transcriptOf(session);
  if (!transcript) return false;
  const r = spawnSync("node", [join(PLUGIN, "scripts", "capture.mjs")], {
    input: JSON.stringify({ session_id: session, transcript_path: transcript, cwd, hook_event_name: "Stop" }),
    env: childEnv(env), encoding: "utf8", timeout: 120_000,
  });
  const turns = join(env.GENIFFY_PLUGIN_HOME, "turns");
  for (const until = Date.now() + 120_000; Date.now() < until; await sleep(250)) {
    if (!existsSync(turns) || !readdirSync(turns).some((f) => f.endsWith(".job.json"))) return r.status === 0;
  }
  return false;
}

// ── one task ─────────────────────────────────────────────────────────────────────────────────────────────────
async function runTask(task) {
  const root = join(RUNS, task.name);
  const space = `bench-${task.name}-${STAMP.toLowerCase()}`;
  const key = await spaceKey(space);
  const out = { task: task.name, trap: task.trap, space, learn: null, learned: null, runs: [] };
  try {
    // 1. the first piece of work, with the add-on saving
    const learnDir = join(root, "learn", task.project);
    const learnHome = join(root, "learn-home");
    prepare(task, learnDir);
    mkdirSync(learnHome, { recursive: true });
    const learnEnv = { GENIFFY_API_KEY: key, GENIFFY_PLUGIN_HOME: learnHome };
    log(task.name, "learn: session starts");
    const learn = await runClaude({ prompt: prompt(task.learn), cwd: learnDir, plugin: true, env: learnEnv,
                                    logFile: join(root, "learn.jsonl"), signature: task.signature });
    learn.check = checkWork(task, "learn", learnDir);
    learn.saved = learn.session ? await saveNow(learn.session, learnDir, learnEnv) : false;
    out.learn = summary(learn);
    log(task.name, `learn: ${learn.trap_hits} trap hits, ${learn.failed_commands} failed commands, work ${learn.check.passed ? "passes" : "FAILS"}`);

    // what Geniffy learned from it
    const until = Date.now() + LEARN_WAIT_MS;
    let skills = [];
    while (Date.now() < until) {
      skills = await skillsOf(key, task.project).catch(() => []);
      if (skills.length) break;
      await sleep(15_000);
    }
    const lessons = await lessonsOf(key, task.project);
    out.learned = {
      skills: skills.map((s) => ({ id: s.id, statement: s.statement, card: s.card })),
      lessons: lessons.map((l) => ({ kind: l.kind, statement: l.statement })),
      waited_s: Math.round((LEARN_WAIT_MS - Math.max(0, until - Date.now())) / 1000),
    };
    log(task.name, `learned ${skills.length} skills, ${lessons.length} lessons`);

    // Claude Code's own memory of the first session's folder, kept to put back before each "own" run
    const ownDir = claudeProjectDir(learnDir);
    const ownMemory = ownDir && existsSync(join(ownDir, "memory")) ? join(root, "own-memory") : null;
    if (ownMemory) cpSync(join(ownDir, "memory"), ownMemory, { recursive: true });
    out.own_memory_files = ownMemory ? readdirSync(ownMemory) : [];

    // 2. the second piece of work, three ways
    for (let i = 1; i <= REPEATS; i++) {
      for (const arm of ARMS) {
        let cwd, env = {}, plugin = false;
        if (arm === "own") {
          cwd = learnDir;
          reset(task, cwd);
          const dir = claudeProjectDir(cwd);
          if (dir) {
            rmSync(join(dir, "memory"), { recursive: true, force: true });
            if (ownMemory) cpSync(ownMemory, join(dir, "memory"), { recursive: true });
          }
        } else {
          cwd = join(root, `${arm}-${i}`, task.project);
          prepare(task, cwd);
        }
        if (arm === "with") {
          const home = join(root, `with-${i}-home`);
          mkdirSync(home, { recursive: true });
          writeFileSync(join(home, "state.json"), JSON.stringify({ paused: true }));
          env = { GENIFFY_API_KEY: key, GENIFFY_PLUGIN_HOME: home };
          plugin = true;
        }
        log(task.name, `${arm} ${i}: session starts`);
        const run = await runClaude({ prompt: prompt(task.again), cwd, plugin, env, logFile: join(root, `${arm}-${i}.jsonl`),
                                      signature: task.signature });
        run.check = checkWork(task, "again", cwd);
        out.runs.push({ arm, repeat: i, ...summary(run) });
        log(task.name, `${arm} ${i}: ${run.trap_hits} trap hits, ${run.failed_commands} failed commands, ${run.tool_calls} tool calls, ` +
                       `work ${run.check.passed ? "passes" : "FAILS"}${run.geniffy_handed ? ", Geniffy handed a fix" : ""}`);
      }
    }
  } finally {
    if (!args.keep) await api("DELETE", `/v1/spaces/${encodeURIComponent(space)}`, ACCOUNT_KEY).catch((e) => log(task.name, "erase:", e.message));
  }
  return out;
}

const prompt = (work) => `${work}\n\nWork only inside this folder. When the work is done and the checks pass, stop.`;

function summary(r) {
  return {
    trap_hits: r.trap_hits, failed_commands: r.failed_commands, tool_calls: r.tool_calls, turns: r.turns, cost_usd: r.cost_usd,
    duration_ms: r.duration_ms ?? r.wall_ms, result: r.result, timed_out: r.timed_out,
    geniffy_handed: r.geniffy_handed, geniffy_briefed: r.geniffy_briefed, passed: r.check?.passed ?? null,
    ...(r.check && !r.check.passed ? { check_output: r.check.output } : {}),
    ...(r.saved !== undefined ? { saved: r.saved } : {}),
    commands: r.commands,
  };
}

// ── the report ───────────────────────────────────────────────────────────────────────────────────────────────
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const fmt = (x, d = 1) => (x === null || x === undefined ? "-" : Number(x).toFixed(d));

function report(results) {
  const cols = [["Trap hits", (r) => r.trap_hits, 1], ["Failed commands", (r) => r.failed_commands, 1],
                ["Tool calls", (r) => r.tool_calls, 1], ["Turns", (r) => r.turns || 0, 1],
                ["Minutes", (r) => (r.duration_ms || 0) / 60000, 2], ["Cost, $", (r) => r.cost_usd || 0, 3]];
  const row = (label, rs) => `| ${label} | ${cols.map(([, f, d]) => fmt(mean(rs.map(f)), d)).join(" | ")} | ` +
                             `${rs.filter((r) => r.passed).length} of ${rs.length} |`;
  const head = (first) => [`| ${first} | ${cols.map(([n]) => `${n} (mean)`).join(" | ")} | Work passes |`,
                           `| ${["---", ...cols.map(() => "---"), "---"].join(" | ")} |`];
  const lines = [`# Before and after: ${STAMP}`, "", `Claude Code (${MODEL}), ${REPEATS} runs of each way per task.`, ""];
  const all = {};
  for (const t of results) {
    const rounds = t.rounds || [{ learn: t.learn, learned: t.learned }];
    const became = rounds.filter((r) => (r.learned?.skills?.length ?? 0) > 0).length;
    lines.push(`## ${t.task}`, "", `Trap: ${t.trap}. First session${rounds.length > 1 ? "s" : ""}: ` +
      `${rounds.map((r) => r.learn?.trap_hits ?? "-").join(" and ")} trap hits; Geniffy learned a skill from ${became} of ${rounds.length}.`,
      "", ...head("Way"));
    for (const arm of ARMS) {
      const rs = t.runs.filter((r) => r.arm === arm);
      if (!rs.length) continue;
      (all[arm] ||= []).push(...rs);
      lines.push(row(arm, rs));
    }
    lines.push("");
  }
  lines.push("## All tasks", "", ...head("Way"));
  for (const [arm, rs] of Object.entries(all)) lines.push(row(arm, rs));
  const w = all.with || [];
  if (w.length) {
    lines.push("", `With the add-on, a fix was handed to Claude at an error in ${w.filter((r) => r.geniffy_handed > 0).length} ` +
      `of ${w.length} sessions, and the session opened with Geniffy's briefing in ${w.filter((r) => r.geniffy_briefed).length}.`);
  }
  lines.push("", "## What each first session taught Geniffy", "");
  for (const t of results) {
    const rounds = t.rounds || [{ learned: t.learned }];
    const s = rounds.map((r) => r.learned?.skills?.[0]).find(Boolean);
    const lesson = rounds.map((r) => r.learned?.lessons?.[0]).find(Boolean);
    lines.push(`- **${t.task}**: ${s ? s.card.split("\n").slice(0, 2).join(" / ")
      : lesson ? (lesson.kind === "rule" ? `no skill; a rule, which every briefing carries: ${lesson.statement}`
        : `no skill; a how-to without proof: ${lesson.statement}`) : "nothing learned in time"}`);
  }
  return lines.join("\n") + "\n";
}

// ── main ─────────────────────────────────────────────────────────────────────────────────────────────────────
// --rescore STAMP[,STAMP...]: count again from the sessions' saved streams (after a task's trap pattern changes), and
// write one report for all of them together. The work checks stay as they were recorded.
// What a published result must not carry: this computer's folders, in any of the ways a shell writes them.
function local(text) {
  let out = String(text ?? "");
  for (const base of [HERE, homedir()]) {
    const win = resolve(base);
    const forms = [win, win.split(String.fromCharCode(92)).join("/"),
                   win.replace(/^([A-Za-z]):/, (m, d) => `/${d.toLowerCase()}`).split(String.fromCharCode(92)).join("/")];
    for (const f of forms) out = out.split(f).join(base === HERE ? "<bench>" : "~");
  }
  return out;
}

if (args.rescore) {
  const stamps = args.rescore.split(",").filter(Boolean);
  const merged = new Map();
  let model = MODEL, repeats = 0;
  for (const stamp of stamps) {
    const rawFile = [join(HERE, "runs", stamp, "results.json"), join(RESULTS, `${stamp}.json`)].find((f) => existsSync(f));
    if (!rawFile) throw new Error(`no results for ${stamp}`);
    const saved = JSON.parse(readFileSync(rawFile, "utf8"));
    model = saved.model;
    repeats += saved.repeats;
    for (const t of saved.results) {
      const task = JSON.parse(readFileSync(join(HERE, "tasks", t.task, "task.json"), "utf8"));
      const again = (file, kept) => {
        const f = join(HERE, "runs", stamp, t.task, file);
        if (!existsSync(f)) return kept;
        const m = measure(readFileSync(f, "utf8"), task.signature);
        return { ...kept, trap_hits: m.trap_hits, failed_commands: m.failed_commands, tool_calls: m.tool_calls,
                 commands: m.commands };
      };
      const runs = t.runs.map((r) => ({ ...again(`${r.arm}-${r.repeat}.jsonl`, r), round: stamp }))
        .map((r) => ({ ...r, commands: (r.commands || []).map((c) => ({ ...c, command: local(c.command) })),
                       ...(r.check_output ? { check_output: local(r.check_output) } : {}) }));
      const learn = t.learn ? again("learn.jsonl", t.learn) : t.learn;
      if (learn) learn.commands = (learn.commands || []).map((c) => ({ ...c, command: local(c.command) }));
      const round = { stamp, learn, learned: t.learned };
      const prev = merged.get(t.task);
      if (prev) {
        prev.runs.push(...runs);
        prev.rounds.push(round);
      } else {
        merged.set(t.task, { ...t, space: undefined, learn, runs, trap: task.trap, rounds: [round] });
      }
    }
  }
  const results = [...merged.values()].sort((a, b) => a.task.localeCompare(b.task));
  const name = args.name || `${stamps.join("+")}-rescored`;
  writeFileSync(join(RESULTS, `${name}.json`), JSON.stringify({ stamps, model, repeats, arms: ARMS, results }, null, 1));
  writeFileSync(join(RESULTS, `${name}.md`), report(results).replace(`# Before and after: ${STAMP}`, `# Before and after: ${stamps.join(" + ")}`)
    .replace(`${REPEATS} runs of each way per task`, `${repeats} runs of each way per task`).replace(`(${MODEL})`, `(${model})`));
  log(`results/${name}.md written`);
  process.exit(0);
}

if (!ACCOUNT_KEY) {
  console.error("Set GENIFFY_ACCOUNT_KEY to a key that reaches your whole account.");
  process.exit(2);
}
mkdirSync(RUNS, { recursive: true });
mkdirSync(RESULTS, { recursive: true });
const tasks = TASKS.map((name) => {
  const t = JSON.parse(readFileSync(join(HERE, "tasks", name, "task.json"), "utf8"));
  return { name, ...t };
});
log(`${tasks.length} tasks, ${ARMS.join("/")} x ${REPEATS}, model ${MODEL}, add-on from ${PLUGIN}`);
const queue = [...tasks];
const results = [];
await Promise.all(Array.from({ length: Math.min(WORKERS, tasks.length) }, async () => {
  while (queue.length) {
    const task = queue.shift();
    try {
      results.push(await runTask(task));
    } catch (e) {
      log(task.name, "STOPPED:", e.message);
      results.push({ task: task.name, error: e.message, runs: [] });
    }
    writeFileSync(join(RUNS, "results.json"), JSON.stringify({ stamp: STAMP, model: MODEL, repeats: REPEATS, arms: ARMS, results }, null, 1));
  }
}));
results.sort((a, b) => a.task.localeCompare(b.task));
// The raw results stay beside the runs (they hold this computer's folders, in the commands the sessions ran);
// --rescore writes the report to publish into results/, without them.
writeFileSync(join(RUNS, "results.json"), JSON.stringify({ stamp: STAMP, model: MODEL, repeats: REPEATS, arms: ARMS, results }, null, 1));
writeFileSync(join(RUNS, "report.md"), report(results));
log(`runs/${STAMP}/report.md written; node run.mjs --rescore ${STAMP} writes the one to publish`);
