// A whole session, the way Claude Code runs it: each turn is saved whole by a process of its own (what was said, every
// tool call and what came back), secrets removed, long output cut, only what is new since the last save, under the
// project it was opened in; and the next session opens with Geniffy's briefing for that project. Beside it, for the
// Sessions page: the tokens, the commits, and whether the agent finished.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { projectName } from "../plugin/scripts/lib.mjs";
import { gitInfo } from "../plugin/scripts/record.mjs";
import { answer, calls, jobs, repo, result, run, said, settled, signedIn, signIn, typed, write } from "./world.mjs";

const project = path.join(os.tmpdir(), "demo-app");
const LOG = Array.from({ length: 400 }, (_, i) => `test ${i} ok`).join("\n");
const head = (dir) => execFileSync("git", ["rev-parse", "HEAD"], { cwd: dir }).toString().trim();
const usage = (input, output, more = {}) => ({ input_tokens: input, output_tokens: output, ...more });
const stop = (session, transcript, more = {}) => ({ hook_event_name: "Stop", session_id: session, cwd: project, transcript_path: transcript, ...more });
const tidy = async ({ fake, home }, ...dirs) => {
  await fake.close();
  for (const d of [home, ...dirs]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
};

test("each turn is saved whole from the transcript, only what is new, and the next session is briefed", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const transcript = path.join(home, "session.jsonl");
  try {
    const asked = typed("Run the upload tests. We deploy on Tuesdays.");
    write(transcript,
      typed("<command-name>/geniffy:status</command-name>"), asked,
      answer([{ type: "thinking", thinking: "private" }, { type: "text", text: "Running them." }, calls("t1", "Bash", { command: "npm test -- upload" })]),
      result("t1", [{ type: "text", text: "FAIL upload: cut at 60 s\n" + LOG }]),
      answer("a subagent's own work", { isSidechain: true }),
      answer("The upload test fails at 60 seconds. Key " + "sk-" + "ant-abcdefghijklmnop1234 is in the env."));
    const input = stop("s9", transcript);
    await run("capture.mjs", { env, input });
    assert.equal(fake.s.remembered.length, 1);
    const saved = fake.s.remembered[0];
    assert.equal(saved.session, "s9");
    assert.equal(saved.project, "demo-app", "where things stand is kept per project");
    assert.deepEqual(saved.messages.map((m) => [m.role, m.name || ""]), [
      ["user", ""], ["assistant", ""], ["tool_call", "Bash"], ["tool", "Bash"], ["assistant", ""]]);
    assert.equal(saved.messages[2].content, '{"command":"npm test -- upload"}');
    const out = saved.messages[3].content;
    assert.ok(out.startsWith("FAIL upload: cut at 60 s") && out.includes("characters cut") && out.length < 2100,
              "a long output is kept as its start and its end");
    assert.equal(saved.messages[0].time, asked.timestamp, "each turn keeps its time");
    assert.doesNotMatch(JSON.stringify(saved), /sk-ant-|private|subagent|geniffy:status/);

    // The next turn: only the new lines go. A line still being written waits.
    write(transcript, typed("Then raise the limit to 120 seconds."));
    fs.appendFileSync(transcript, JSON.stringify(answer("Raising the limit to 120 seconds now.")));
    await run("capture.mjs", { env, input });
    assert.equal(fake.s.remembered.length, 2);
    assert.deepEqual(said(fake.s.remembered[1]), ["Then raise the limit to 120 seconds."]);
    fs.appendFileSync(transcript, "\n");
    await run("capture.mjs", { env, input });
    assert.deepEqual(said(fake.s.remembered[2]), ["Raising the limit to 120 seconds now."]);
    await run("capture.mjs", { env, input });
    assert.equal(fake.s.remembered.length, 3, "nothing new, nothing sent");

    // The next session opens with the briefing for the project.
    fake.s.briefing = {
      project: "demo-app", briefing: "Where things stand (demo-app):\n- Focus: the upload limit\n- Next: raise it to 120 s",
      now: [{ project: "demo-app" }], due: [{ id: 1 }], lessons: [], episodes: [{ id: 1 }, { id: 2 }], memories: [{ id: "memory:1" }] };
    const start = JSON.parse((await run("session-start.mjs", { env, input: { session_id: "s10", cwd: project, source: "startup" } })).out);
    assert.match(start.hookSpecificOutput.additionalContext, /Where things stand \(demo-app\):\n- Focus: the upload limit/);
    assert.equal(start.systemMessage,
                 "Geniffy: recalled where things stand, 1 thing due, 2 earlier episodes and 1 memory");
    assert.deepEqual(fake.s.briefed[0], { project: "demo-app", budget_chars: 7000, tool: "claude-code", session: "s10" });
  } finally {
    await tidy(world);
  }
});

test("a zero byte, half an emoji or a cut through one never stops a save", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const transcript = path.join(home, "session.jsonl");
  try {
    write(transcript, typed("What does it run on? I wrote \\u0000 in letters."), answer([calls("t1", "Bash", { command: "wmic os get caption" })]),
      result("t1", "Windows\u0000 11\u0000 \ud83d"), answer([calls("t2", "Bash", { command: "npm run party" })]),
      result("t2", "!" + "🎉".repeat(3000)), answer("Windows 11 🎉"));
    await run("capture.mjs", { env, input: stop("z1", transcript) });
    assert.equal(fake.s.remembered.length, 1, "saved the first time");
    const [asked, , os, , party, last] = fake.s.remembered[0].messages.map((m) => m.content);
    assert.ok(asked.endsWith("I wrote \\u0000 in letters."), "what only looks like one stays");
    assert.equal(os, "Windows 11 ");
    assert.ok(party.startsWith("!🎉") && party.includes("characters cut") && Buffer.from(party).toString() === party, "cut between two, not through one");
    assert.equal(last, "Windows 11 🎉");
  } finally {
    await tidy(world);
  }
});

test("what happens while paused is never sent, and a save that fails is sent next time", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const transcript = path.join(home, "session.jsonl");
  try {
    write(transcript, typed("Our staging database is in Pune.", { timestamp: new Date().toISOString() }));
    const input = stop("p1", transcript);
    fs.writeFileSync(path.join(home, "state.json"), JSON.stringify({ paused: true }));
    await run("capture.mjs", { env, input });
    assert.equal(fake.s.remembered.length, 0, "paused: nothing leaves this computer");
    // written after the hook: still from the pause
    write(transcript, answer("Noted: the staging database is in Pune.", { timestamp: new Date().toISOString() }));
    fs.writeFileSync(path.join(home, "state.json"), JSON.stringify({ paused: false }));
    write(transcript, typed("The release goes out on Friday."));
    fake.s.access.clear();      // the server refuses the sign-in: the save fails
    fake.s.ended = true;
    await run("capture.mjs", { env, input });
    assert.equal(fake.s.remembered.length, 0);
    fake.s.ended = false;
    signIn(fake, home);
    await run("capture.mjs", { env, input });
    assert.equal(fake.s.remembered.length, 1, "what failed goes with the next save");
    assert.deepEqual(said(fake.s.remembered[0]), ["The release goes out on Friday."], "and what was said while paused never goes");
    assert.deepEqual(jobs(home), [], "the one that failed is done with too");
  } finally {
    await tidy(world);
  }
});

test("a turn typed while paused stays out as a whole: saving came back on in the middle of it, or no hook ran", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const { dir, git } = repo();
  const t = path.join(home, "live.jsonl"), turnEnds = () => run("capture.mjs", { env, input: stop("live", t, { cwd: dir }) });
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const live = (...lines) => write(t, ...lines.map((l) => ({ ...l, timestamp: new Date().toISOString() })));   // as it happens
  const elsewhere = async (arg) => {                // the same computer, another window
    await wait(30);
    const { out } = await run("pause.mjs", { env, args: [arg] });
    await wait(30);
    return out;
  };
  try {
    await run("session-start.mjs", { env, input: { session_id: "live", cwd: dir, source: "startup", transcript_path: t } });
    live(typed("The invoices go out on the 3rd."), answer("Noted, the 3rd."));
    await turnEnds();
    assert.equal(fake.s.remembered.length, 1);

    assert.match(await elsewhere("on"), /paused/);
    live(typed("Between us: two people leave in March."));
    fs.writeFileSync(path.join(dir, "src/v4.css"), "b{}");
    git("commit", "-q", "-am", "Take two names off the rota");
    assert.match(await elsewhere("off"), /back on/);
    live(answer("Understood: two people leave in March."));
    await turnEnds();
    assert.equal(fake.s.remembered.length, 1, "nothing of that turn goes, its answer neither");

    await wait(1100);                                // git keeps whole seconds
    fs.writeFileSync(path.join(dir, "src/v4.css"), "c{}");
    git("commit", "-q", "-am", "Write the README");
    live(typed("Now the README."), answer("Written."));
    await turnEnds();
    assert.deepEqual(said(fake.s.remembered[1]), ["Now the README.", "Written."]);
    assert.deepEqual(fake.s.remembered[1].session_meta.commits.map((c) => c.subject), ["Write the README"]);

    await elsewhere("on");
    live(typed("The letter from the bank came."), answer("Noted."));   // and the window is closed: no hook
    await elsewhere("off");
    live(typed("Back to the tests."), answer("They pass."));
    await turnEnds();
    assert.deepEqual(said(fake.s.remembered[2]), ["Back to the tests.", "They pass."]);
    assert.ok(!/two people|rota|bank/.test(JSON.stringify(fake.s.remembered)), "nothing from a pause was ever sent");

    await elsewhere("off");                          // typed when saving was on: nothing is left out for it
    live(typed("And the changelog."));
    await elsewhere("off");
    live(answer("Done."));
    await turnEnds();
    assert.deepEqual(said(fake.s.remembered[3]), ["And the changelog.", "Done."]);
  } finally {
    await tidy(world, dir);
  }
});

test("a pause made in the Geniffy app holds here too: what it refused is not sent later", async () => {
  for (const how of ["refused", "told"]) {
    const world = await signedIn();
    const { fake, home, env } = world;
    const t = path.join(home, "live.jsonl"), turnEnds = () => run("capture.mjs", { env, input: stop("live", t) });
    const live = (...lines) => write(t, ...lines.map((l) => ({ ...l, timestamp: new Date().toISOString() })));
    try {
      live(typed("The invoices go out on the 3rd."), answer("Noted, the 3rd."));
      await turnEnds();
      fake.s.paused = how;
      live(typed("Between us: two people leave in March."), answer("Understood, in March."));
      await turnEnds();
      assert.deepEqual(jobs(home), [], "nothing waits to be sent again");
      assert.match((await run("status.mjs", { env })).out, /Saving is paused in Geniffy/);
      fake.s.paused = null;
      await run("session-start.mjs", { env, input: { session_id: "next", cwd: project, source: "startup" } });
      live(typed("Now the README."), answer("Written."));
      await turnEnds();
      assert.deepEqual(fake.s.remembered.map(said), [["The invoices go out on the 3rd.", "Noted, the 3rd."], ["Now the README.", "Written."]]);
    } finally {
      await tidy(world);
    }
  }
});

test("the last save of a session that could not be sent goes when the next session starts", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const t = path.join(home, "t.jsonl"), old = path.join(home, "old.jsonl");
  const start = () => run("session-start.mjs", { env, input: { session_id: "next", cwd: project, source: "startup" } });
  try {
    fake.s.refuseAfter = 0;
    write(t, typed("We keep the invoices for seven years."), answer("Noted, seven years.", { usage: usage(3, 2) }));
    await run("capture.mjs", { env, input: stop("gone", t) });
    write(t, typed("And the receipts for two."), answer("Two years for the receipts."));
    await run("capture.mjs", { env, input: stop("gone", t) });
    assert.equal(fake.s.remembered.length, 0);
    assert.deepEqual(jobs(home).map((j) => [j.job.session, Boolean(j.job.failed)]), [["gone", true]], "one job stands for both turns");
    await start();
    await settled(home);
    assert.equal(jobs(home).length, 1, "still no answer: it waits for the next one");

    fake.s.refuseAfter = null;
    // one a computer left eight days ago is let go
    const turns = path.join(home, "turns"), ago = Date.now() - 8 * 24 * 3600_000;
    write(old, typed("Something from long ago, never sent."), answer("Long ago."));
    fs.writeFileSync(path.join(turns, `older.${ago}-7.job.json`), JSON.stringify({ ...stop("older", old), session: "older", transcript: old, dir: project, event: "Stop", failed: "x" }));
    await start();
    for (let i = 0; i < 200 && jobs(home).length; i += 1) await new Promise((ok) => setTimeout(ok, 50));
    assert.deepEqual(jobs(home), []);
    assert.deepEqual(fake.s.remembered.map((r) => r.session), ["gone"]);
    assert.deepEqual(said(fake.s.remembered[0]), ["We keep the invoices for seven years.", "Noted, seven years.",
      "And the receipts for two.", "Two years for the receipts."]);
    assert.equal(fake.s.remembered[0].session_meta.finished, true);
    await start();
    await settled(home);
    assert.equal(fake.s.remembered.length, 1, "once");
  } finally {
    await tidy(world);
  }
});

test("each save says what only Claude Code sees: its version, the model, the tokens, the branch and the commits, each once", async () => {
  const world = await signedIn();
  const { fake, env, home } = world;
  const { dir, git } = repo();
  const t = path.join(home, "t.jsonl");
  const input = stop("sess-1", t, { cwd: path.join(dir, "src") });
  const here = { ...env, CLAUDE_PROJECT_DIR: dir };                              // Claude has gone into src: still this project
  try {
    await run("session-start.mjs", { env: here, input: { session_id: "sess-1", cwd: dir, source: "startup" } });
    fs.writeFileSync(path.join(dir, "manage.py"), "print('fixed')\n");
    git("commit", "-q", "-am", "Rebuild the fixture at schema 4");               // in its very first turn
    write(t, typed("The tests fail since the destination column went in."),
          answer([{ type: "thinking", thinking: "hm" }], { id: "m1", usage: usage(10, 4) }),
          answer("Looking.", { id: "m1", usage: usage(10, 4) }),                  // one answer over two lines: counted once
          answer("Rebuilt it at schema 4.", { id: "m2", usage: usage(5, 6, { cache_read_input_tokens: 900 }) }));
    const sub = path.join(home, "t", "subagents");
    fs.mkdirSync(sub, { recursive: true });
    const inside = answer("x", { id: "s1", model: "claude-haiku-5-5", usage: usage(100, 20), timestamp: new Date().toISOString() });
    write(path.join(sub, "agent-1.jsonl"), inside);
    await run("capture.mjs", { input: { ...input, last_assistant_message: "Rebuilt it at schema 4." }, env: here });
    const [one] = fake.s.remembered;
    assert.equal(one.project, path.basename(dir));
    const meta = one.session_meta;
    assert.match(meta.addon, /^\d+\.\d+\.\d+$/);
    assert.deepEqual([meta.tool, meta.tool_version, meta.model, meta.branch, meta.head, meta.remote, meta.finished],
                     ["claude-code", "2.1.337", "claude-sonnet-5-5", "fix/fixture", head(dir), "https://github.com/acme/shipments.git", true]);
    assert.deepEqual(meta.commits.map((c) => c.subject), ["Rebuild the fixture at schema 4"]);
    assert.deepEqual(meta.usage, { "claude-sonnet-5-5": { input: 15, cache_read: 900, output: 10 }, "claude-haiku-5-5": { input: 100, output: 20 } },
                     "the session's own answers and its sub-agents'");
    assert.ok(!JSON.stringify(one).includes("s3cr3t"), "a remote's token stays on this computer");

    write(t, typed("Now check the docs folder mentions the new schema."), answer("It does, in two places.", { id: "m3", usage: usage(7, 2) }));
    await run("capture.mjs", { input, env: here });
    const two = fake.s.remembered[1].session_meta;
    assert.equal(two.commits, undefined, "a commit is sent once");
    assert.deepEqual(two.usage, { "claude-sonnet-5-5": { input: 7, output: 2 } }, "and so is every token");
  } finally {
    await tidy(world, dir);
  }
});

test("a pull or another branch brings in nobody else's commits", () => {
  const { dir, git } = repo();
  const was = { head: head(dir), at: new Date().toISOString() };
  fs.writeFileSync(path.join(dir, "old.txt"), "1");
  git("add", ".");
  execFileSync("git", ["commit", "-q", "-m", "Somebody's commit of last week"], { cwd: dir, stdio: "ignore",
    env: { ...process.env, GIT_COMMITTER_DATE: "2026-01-02T10:00:00Z", GIT_AUTHOR_DATE: "2026-01-02T10:00:00Z" } });
  fs.writeFileSync(path.join(dir, "new.txt"), "1");
  git("add", ".");
  git("commit", "-q", "-m", "Made in this session");
  assert.deepEqual(gitInfo(dir, was).commits.map((c) => c.subject), ["Made in this session"]);
  assert.deepEqual(gitInfo(dir, null).commits, [], "the first look only says where the code stands");
  assert.equal(gitInfo(os.tmpdir(), null), null, "a folder that is not a repository sends no git part");
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

test("a long session goes in parts, and one that fails halfway is finished by the next save with no token counted twice", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const t = path.join(home, "t.jsonl");
  try {
    const turns = Array.from({ length: 450 }, (_, i) => [typed(`Question number ${i}`), answer(`Answer number ${i}`, { id: `m${i}`, usage: usage(1, 1) })]).flat();
    write(t, ...turns);
    fake.s.refuseAfter = 2;                                                        // the third part is refused
    const input = stop("long", t);
    await run("capture.mjs", { env, input });
    assert.equal(fake.s.remembered.length, 2);
    assert.match(JSON.parse(fs.readFileSync(path.join(home, "state.json"), "utf8")).last_error, /HTTP 503/, "the status says so");
    fake.s.refuseAfter = null;
    await run("capture.mjs", { env, input });
    const words = turns.map((e) => (typeof e.message.content === "string" ? e.message.content : e.message.content[0].text));
    assert.deepEqual(fake.s.remembered.flatMap(said), words, "every turn, in order, once");
    const tokens = fake.s.remembered.reduce((n, r) => n + (r.session_meta.usage["claude-sonnet-5-5"]?.input || 0), 0);
    assert.equal(tokens, 450, "each answer's tokens once");
    assert.deepEqual(fake.s.remembered.map((r) => r.session_meta.finished === true),
                     [...Array(fake.s.remembered.length - 1).fill(false), true], "only the last part is its end");
  } finally {
    await tidy(world);
  }
});

test("two turns that end close together never send the same lines twice", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const t = path.join(home, "t.jsonl");
  try {
    fake.s.slowMs = 250;
    write(t, typed("The first question of the session"), answer("The first answer of it"));
    const input = stop("twice", t);
    await Promise.all([1, 2, 3].map(() => run("capture.mjs", { env, input, wait: false })));
    write(t, typed("The second question of the session"), answer("The second answer of it"));
    await run("capture.mjs", { env, input });
    assert.deepEqual(fake.s.remembered.flatMap(said), ["The first question of the session", "The first answer of it",
      "The second question of the session", "The second answer of it"]);
  } finally {
    await tidy(world);
  }
});

test("the hook is done at once, and the save goes on behind it until Claude's last words are in the transcript", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const t = path.join(home, "t.jsonl");
  const words = "It uses port 5600,\nas the script says.";
  try {
    fake.s.slowMs = 1500;
    write(t, typed("Which port does the test database use?"));
    const began = performance.now();
    await run("capture.mjs", { env, wait: false, input: stop("late", t, { last_assistant_message: words }) });
    assert.ok(performance.now() - began < 1500, "it never waits for Geniffy");
    write(t, answer(words));                                                       // written a moment after the hook
    await settled(home);
    assert.deepEqual(said(fake.s.remembered[0]), ["Which port does the test database use?", words]);
  } finally {
    await tidy(world);
  }
});

test("a turn an error cuts off, and one the person closes, are saved too, and neither reads as finished", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const t = path.join(home, "t.jsonl"), error = "API Error: 529 overloaded_error";
  try {
    write(t, typed("Move the uploads to the new bucket."),
          answer([{ type: "text", text: "Moving them." }, calls("t1", "Bash", { command: "aws s3 sync a b" })]),
          answer(error, { model: "<synthetic>", isApiErrorMessage: true }));
    await run("capture.mjs", { env, input: stop("cut", t, { hook_event_name: "StopFailure", error: "overloaded", last_assistant_message: error }) });
    assert.deepEqual(fake.s.remembered[0].messages.map((m) => m.role), ["user", "assistant", "tool_call"]);
    assert.equal(fake.s.remembered[0].session_meta.finished, undefined);
    assert.ok(!JSON.stringify(fake.s.remembered).includes("overloaded"), "an error is not Claude's words");
    write(t, result("t1", "upload: 3 files"), typed("[Request interrupted by user]"));
    await run("capture.mjs", { env, input: stop("cut", t, { hook_event_name: "SessionEnd", reason: "prompt_input_exit" }) });
    assert.deepEqual(fake.s.remembered[1].messages.map((m) => [m.role, m.name || "", m.content]),
                     [["tool", "Bash", "upload: 3 files"], ["user", "", "[Request interrupted by user]"]], "its result still says whose it is");
    assert.equal(fake.s.remembered[1].session_meta.finished, undefined);
  } finally {
    await tidy(world);
  }
});

test("on a server, the end of the session waits for its save, as long as Claude Code lets it", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const t = path.join(home, "t.jsonl");
  try {
    fake.s.key = "gnf_live_" + "k".repeat(43);
    fake.s.slowMs = 400;
    write(t, typed("Check the nightly build and say what broke."), answer("Nothing broke."));
    const input = stop("ci", t, { hook_event_name: "SessionEnd", reason: "other" });
    const ci = { ...env, GENIFFY_API_KEY: fake.s.key, CLAUDE_CODE_SESSIONEND_HOOKS_TIMEOUT_MS: "20000" };
    await run("capture.mjs", { env: ci, wait: false, input });
    assert.equal(fake.s.remembered.length, 1, "saved by the time the hook is done");
    fake.s.slowMs = 4000;
    write(t, typed("And the one before it?"), answer("That one was fine as well."));
    const began = performance.now();
    await run("capture.mjs", { env: { ...ci, CLAUDE_CODE_SESSIONEND_HOOKS_TIMEOUT_MS: "" }, wait: false, input });
    assert.ok(performance.now() - began < 1500, "never longer than Claude Code gives it");
    await settled(home);
    assert.equal(fake.s.remembered.length, 2, "and the save goes on behind it");
  } finally {
    await tidy(world);
  }
});

test("a forked session saves what is its own, not the history it was given", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const t = path.join(home, "fork.jsonl");
  const ago = (s) => ({ timestamp: new Date(Date.now() - s * 1000).toISOString() });
  try {
    await run("session-start.mjs", { env, input: { session_id: "fork", cwd: project, source: "fork", transcript_path: t } });
    write(t, typed("The history of the other session", ago(60)), answer("Saved from there already", { id: "old", usage: usage(50, 50), ...ago(55) }),
          typed("Now try it the other way."), answer("Trying it the other way.", { id: "new", usage: usage(3, 4) }));
    await run("capture.mjs", { env, input: stop("fork", t) });
    assert.deepEqual(said(fake.s.remembered[0]), ["Now try it the other way.", "Trying it the other way."]);
    assert.deepEqual(fake.s.remembered[0].session_meta.usage, { "claude-sonnet-5-5": { input: 3, output: 4 } });
  } finally {
    await tidy(world);
  }
});

test("a session in a worktree Claude Code made is the project's own, and a command in PowerShell is met like one in Bash", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const { dir, git } = repo();
  const tree = path.join(dir, ".claude", "worktrees", "brave-fox"), t = path.join(home, "t.jsonl");
  const CARD = "Skill: rebuild the test fixture";
  fake.s.skills = [{ id: 9, review: "live", only: "SchemaMismatch", card: CARD, mentions: { files: [], commands: [], symbols: [] } }];
  fake.s.attempts = [{ id: 21, review: "live", line: "- Ran python manage.py migrate. Why it did not work: wrong database.",
                       mentions: { files: [], commands: [".venv/bin/python manage.py migrate"], symbols: [] } }];
  try {
    git("worktree", "add", "-q", tree);
    const here = { ...env, CLAUDE_PROJECT_DIR: tree };
    await run("session-start.mjs", { env: here, input: { session_id: "w", cwd: tree, source: "startup" } });
    assert.equal(fake.s.listed[0].project, path.basename(dir));
    write(t, typed("Rebuild the fixture in this worktree."), answer("Rebuilt."));
    await run("capture.mjs", { env: here, input: stop("w", t, { cwd: tree }) });
    assert.equal(fake.s.remembered[0].project, path.basename(dir));
    for (const tool_name of ["Bash", "PowerShell"]) {
      const hook = { session_id: `w-${tool_name}`, cwd: tree, tool_name, tool_use_id: "t" };
      const failed = await run("recall.mjs", { env: here, input: { ...hook, hook_event_name: "PostToolUseFailure",
        tool_input: { command: "pytest -q" }, error: "Exit code 1\napp.db.SchemaMismatch: version mismatch" } });
      assert.ok(JSON.parse(failed.out).hookSpecificOutput.additionalContext.includes(CARD), tool_name);
      const before = await run("pretool.mjs", { env: here, input: { ...hook, hook_event_name: "PreToolUse",
        tool_input: { command: "& .\\.venv\\Scripts\\python.exe manage.py migrate | Select-Object -Last 5" } } });
      assert.ok(JSON.parse(before.out).hookSpecificOutput.additionalContext.includes("wrong database"), tool_name);
    }
  } finally {
    await tidy(world, dir);
  }
});

test("a worktree made by hand is its repository's project, and anything else is named by its own folder", () => {
  const { dir, git } = repo();
  const tree = path.join(os.tmpdir(), `${path.basename(dir)}-fix`), part = path.join(dir, "vendor", "lib");
  try {
    git("worktree", "add", "-q", tree);
    assert.equal(projectName(tree), path.basename(dir));
    assert.equal(projectName(dir), path.basename(dir));
    assert.equal(projectName(path.join(tree, "src")), "src", "a folder inside is named as it is in the repository itself");
    fs.mkdirSync(part, { recursive: true });
    fs.writeFileSync(path.join(part, ".git"), "gitdir: ../../.git/modules/vendor/lib\n");
    assert.equal(projectName(part), "lib", "a submodule is a project of its own");
  } finally {
    git("worktree", "remove", "--force", tree);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("a save left behind by a computer that was switched off does not block the next one", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const t = path.join(home, "t.jsonl"), lock = path.join(home, "locks", "dead");
  try {
    fs.mkdirSync(lock, { recursive: true });
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(lock, old, old);
    write(t, typed("Does the deploy still run on Tuesdays?"), answer("Yes, at ten."));
    await run("capture.mjs", { env, input: stop("dead", t) });
    assert.equal(fake.s.remembered.length, 1);
    assert.ok(!fs.existsSync(lock), "and it leaves nothing behind");
  } finally {
    await tidy(world);
  }
});
