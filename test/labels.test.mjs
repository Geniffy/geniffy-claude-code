// 0.10: the person sees the same lines in every agent (labels.mjs). While Geniffy looks; what a session opens with, or
// that nothing is there for the project yet; what a prompt recalled; what the session's saves taught, as it grows; that
// Geniffy could not be reached, once a session; and the line that closes the last session here, with its page, once.
// Never a line for work that did not happen.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  NOTHING, RETRIEVING, UNREACHABLE, afterRecall, lastSession, opened, recalled, saved,
} from "../plugin/scripts/labels.mjs";
import { repo, run, signedIn } from "./world.mjs";

const HOOKS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "plugin", "hooks", "hooks.json");
const PAGE = "https://geniffy.com/app/sessions/77";

test("the words: what was recalled, saved, nothing yet, and a failure, each counted right", () => {
  assert.equal(RETRIEVING, "Geniffy: retrieving relevant memories");
  assert.equal(NOTHING, "Geniffy: nothing relevant yet");
  assert.equal(recalled(1), "Geniffy: recalled 1 memory");
  assert.equal(recalled(3, "calm.css"), "Geniffy: recalled 3 memories about calm.css");
  assert.equal(saved(2), "Geniffy: saved 2 memories");
  assert.equal(opened({ now: 1, due: 2, episodes: 3, lessons: 1, memories: 5 }),
               "Geniffy: recalled where things stand, 2 things due, 3 earlier episodes, 1 lesson and 5 memories");
  assert.equal(opened({ memories: 1 }, "Acme"), "Geniffy: recalled 1 memory from Acme");
  assert.equal(opened({ held: true }), "Geniffy: recalled this project's briefing", "said, though nothing was counted");
  assert.equal(opened({}), NOTHING);
  assert.equal(opened({}, "Acme"), "Geniffy: nothing relevant yet in Acme");
  assert.equal(lastSession({ memories: 4, url: PAGE }), `Geniffy: your last session here saved 4 memories. Review them: ${PAGE}`);
  for (const nothing of [null, {}, { memories: 0, url: PAGE }, { memories: 2 }, { memories: 2, url: "javascript:alert(1)" }]) {
    assert.equal(lastSession(nothing), null, "a session that taught nothing, or no page to review it on, says nothing");
  }
  assert.ok([RETRIEVING, NOTHING, UNREACHABLE].every((w) => w.length <= 64), "short enough for any status line");
});

test("after a recall: a failure once a session, a save as its number grows, and nothing for a prompt nothing bears on", () => {
  let notes = {};
  const step = (found, kept) => {
    const out = afterRecall(notes, found, kept);
    notes = out.notes;
    return out.lines;
  };
  assert.deepEqual(step(0, undefined), [], "nothing bears on it: nothing is said");
  assert.deepEqual(step(2, 0), ["Geniffy: recalled 2 memories"]);
  assert.deepEqual(step(null), [UNREACHABLE]);
  assert.deepEqual(step(null), [], "said once a session");
  assert.deepEqual(step(0, 3), ["Geniffy: saved 3 memories"]);
  assert.deepEqual(step(1, 3), ["Geniffy: recalled 1 memory"], "the same number is not said again");
  assert.deepEqual(step(0, 4), ["Geniffy: saved 1 memory"], "only what is new");
  assert.deepEqual(step(0, 2), [], "fewer (one was corrected away): nothing is claimed");
  assert.deepEqual(step(0, 3), ["Geniffy: saved 1 memory"]);
  assert.deepEqual(notes, { unreachable: true, saved: 3 });
});

test("Claude Code shows the spinner line while the hooks that recall run, and only those", () => {
  const hooks = JSON.parse(fs.readFileSync(HOOKS, "utf8")).hooks;
  const spun = Object.entries(hooks).flatMap(([event, groups]) =>
    groups.flatMap((g) => g.hooks.filter((h) => h.statusMessage).map((h) => [event, h.statusMessage])));
  assert.deepEqual(spun, [["SessionStart", RETRIEVING], ["UserPromptSubmit", RETRIEVING], ["PostToolUseFailure", RETRIEVING]]);
});

const project = path.join(os.tmpdir(), "label-app");
const start = async (env, session) =>
  JSON.parse((await run("session-start.mjs", { env, input: { session_id: session, cwd: project, source: "startup" } })).out);

test("a session opens on what it recalled and, once, on what the last session here saved, with its page", async () => {
  const world = await signedIn();
  const { fake, env } = world;
  try {
    fake.s.briefing = { project: "label-app", briefing: "Where things stand (label-app):\n- Focus: labels", now: [{ id: 1 }],
                        due: [], lessons: [], episodes: [], memories: [{ id: "memory:1" }, { id: "memory:2" }],
                        last_session: { memories: 4, url: PAGE, about: "Labels in every agent", ended_at: "2026-12-18T22:00:00Z" } };
    let out = await start(env, "l1");
    assert.equal(out.systemMessage, "Geniffy: recalled where things stand and 2 memories\n" +
                 `Geniffy: your last session here saved 4 memories. Review them: ${PAGE}`);
    assert.doesNotMatch(out.hookSpecificOutput.additionalContext, /last session|sessions\/77/, "for the person, not the agent");
    out = await start(env, "l2");
    assert.equal(out.systemMessage, "Geniffy: recalled where things stand and 2 memories", "said once, however many open after it");
    fake.s.briefing = { ...fake.s.briefing, last_session: { memories: 1, url: "https://geniffy.com/app/sessions/78" } };
    out = await start(env, "l3");
    assert.match(out.systemMessage, /\nGeniffy: your last session here saved 1 memory\. Review them: https:\/\/geniffy\.com\/app\/sessions\/78$/);

    // a project the memory holds nothing about yet: said so, and the agent is told it learns from this session
    fake.s.briefing = { project: "label-app", briefing: "", now: [], due: [], lessons: [], episodes: [], memories: [] };
    out = await start(env, "l4");
    assert.equal(out.systemMessage, NOTHING);
    assert.match(out.hookSpecificOutput.additionalContext, /holds nothing yet/);
  } finally {
    await world.fake.close();
    fs.rmSync(world.home, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("a Geniffy that does not answer is said once a session, never as an empty memory", async () => {
  const world = await signedIn();
  const { fake, env } = world;
  const { dir } = repo();
  try {
    fake.s.down = true;
    const out = await start(env, "d1");
    assert.equal(out.systemMessage, UNREACHABLE);
    assert.match(out.hookSpecificOutput.additionalContext, /did not answer just now/);
    assert.doesNotMatch(out.hookSpecificOutput.additionalContext, /holds nothing/, "no claim that the memory is empty");
    const ask = (prompt, session) => ({ hook_event_name: "UserPromptSubmit", session_id: session, cwd: dir, prompt });
    let r = await run("prompt.mjs", { env, input: ask("Why do the upload tests fail at sixty seconds", "d1") });
    assert.equal(r.out, "", "the session was told already as it opened");
    r = await run("prompt.mjs", { env, input: ask("Why do the upload tests fail at sixty seconds", "d2") });
    assert.deepEqual(JSON.parse(r.out), { systemMessage: UNREACHABLE }, "a session that opened elsewhere: told once, and the prompt goes on");
    r = await run("prompt.mjs", { env, input: ask("And what about the download tests then", "d2") });
    assert.equal(r.out, "");
  } finally {
    await fake.close();
    fs.rmSync(world.home, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("each prompt says what the session's saves taught since it was last said", async () => {
  const world = await signedIn();
  const { fake, env } = world;
  const { dir } = repo();
  let kept = 0;
  fake.s.turn = (args) => ({ turn: true, briefing: /schema/.test(args.cue) ? "What is known (facts):\n- [2026-12-01] The fixture is sample.db" : "",
                             lessons: [], attempts: [], memories: /schema/.test(args.cue) ? [{ id: "memory:5" }] : [],
                             ...(kept ? { saved: { memories: kept, url: PAGE } } : {}) });
  const ask = (prompt) => ({ hook_event_name: "UserPromptSubmit", session_id: "k1", cwd: dir, prompt });
  try {
    let r = await run("prompt.mjs", { env, input: ask("Rename the sidebar component to Nav") });
    assert.equal(r.out, "", "nothing bears on it and nothing saved yet");
    kept = 3;
    r = await run("prompt.mjs", { env, input: ask("Rename the header component to Top") });
    assert.deepEqual(JSON.parse(r.out), { systemMessage: "Geniffy: saved 3 memories" }, "a line, and nothing added for the agent");
    kept = 5;
    r = await run("prompt.mjs", { env, input: ask("The schema version went up again, why") });
    const out = JSON.parse(r.out);
    assert.equal(out.systemMessage, "Geniffy: recalled 1 memory\nGeniffy: saved 2 memories");
    assert.match(out.hookSpecificOutput.additionalContext, /The fixture is sample\.db/);
    r = await run("prompt.mjs", { env, input: ask("Rename the footer component to Bottom") });
    assert.equal(r.out, "", "nothing new");
  } finally {
    await fake.close();
    fs.rmSync(world.home, { recursive: true, force: true, maxRetries: 5 });
  }
});
