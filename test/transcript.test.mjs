// A session's transcript, read as Claude Code writes it: who said what (and what only looks as if the person said it),
// each call with what came back and the lines it changed, the tokens of each answer once, sub-agents' tokens by time, and
// only the new part of a file of any length.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { linesFrom, placeOfSave } from "../plugin/scripts/lines.mjs";
import { entryOf, reader, says, subagentUse, useOf } from "../plugin/scripts/transcript.mjs";
import { answer, calls, result, typed, write } from "./world.mjs";

const dir = path.join(os.tmpdir(), "demo-app");
const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "geniffy-tr-")), "s.jsonl");

// every entry, as it is read back from its line
function read(entries, opts = {}) {
  const r = reader({ dir, ...opts });
  return entries.flatMap((e) => {
    const back = entryOf(JSON.stringify(e));
    return back ? r.read(back).messages : [];
  });
}
const pairs = (messages) => messages.map((m) => [m.role, m.content]);

test("what the person said, and not what only stands under their name", () => {
  const queued = (a) => ({ type: "attachment", timestamp: "2026-12-11T10:00:00Z", attachment: { type: "queued_command", commandMode: "prompt", ...a } });
  assert.deepEqual(pairs(read([
    typed("Use pnpm here."),
    typed([{ type: "text", text: "<ide_opened_file>src/a.ts</ide_opened_file>" }, { type: "text", text: "Why does this fail?" }]),
    typed("<command-message>review</command-message>\n<command-name>/review</command-name>\n<command-args>the last commit</command-args>"),
    typed("<command-message>ship</command-message>\n<command-name>/ship</command-name>"),
    queued({ prompt: "No, not npm: pnpm.", origin: { kind: "human" } }),                          // typed while Claude worked
    queued({ prompt: [{ type: "text", text: "And keep the old test." }] }),
    typed("The nightly check", { origin: { kind: "task-notification", subkind: "scheduled-trigger" } }),
    typed("[Request interrupted by user]"),
    // not theirs
    typed("<command-name>/clear</command-name>\n<command-message>clear</command-message>\n<command-args></command-args>"),
    typed("<command-message>geniffy:status</command-message>\n<command-name>/geniffy:status</command-name>"),
    typed("<bash-input>ls</bash-input>"),
    typed("This session is being continued from a previous conversation", { isCompactSummary: true, isVisibleInTranscriptOnly: true }),
    typed("Say hello to the team and then stop.", { isMeta: true }),
    typed("<task-notification>done</task-notification>", { origin: { kind: "task-notification" } }),
    typed("Another session says hello", { origin: { kind: "peer" } }),
    queued({ prompt: "A background command ended", commandMode: "task-notification" }),
    queued({ prompt: "From another session", origin: { kind: "peer" } }),
    typed("a sub-agent's own task", { isSidechain: true }),
    typed("Copied from the session this one was branched from", { forkedFrom: { sessionId: "x", messageUuid: "y" } }),
  ])), [
    ["user", "Use pnpm here."], ["user", "Why does this fail?"], ["user", "/review the last commit"], ["user", "/ship"],
    ["user", "No, not npm: pnpm."], ["user", "And keep the old test."], ["user", "The nightly check"], ["user", "[Request interrupted by user]"],
  ]);
});

test("what Claude said, and not an error of the API under its name", () => {
  const r = reader({ dir });
  const out = [answer([{ type: "thinking", thinking: "private" }, { type: "text", text: "On it." }]),
               answer("API Error: 529 overloaded", { model: "<synthetic>", isApiErrorMessage: true }),
               answer("No response requested.", { model: "<synthetic>" }), answer("Done.", { model: "claude-opus-5-5" })].flatMap((e) => r.read(e).messages);
  assert.deepEqual(pairs(out), [["assistant", "On it."], ["assistant", "Done."]]);
  assert.deepEqual(r.info, { model: "claude-opus-5-5", branch: "fix/fixture", version: "2.1.337" });
});

test("what the person chose when Claude asked is theirs, in their words", () => {
  const out = read([answer([calls("q", "AskUserQuestion", { questions: [{ question: "Which database?" }] })]),
    result("q", "User has answered your questions", { toolUseResult: { answers: { "Which database?": "Postgres, the one on port 5600", "And tests?": ["unit", "end to end"] } } })]);
  assert.equal(out.at(-1).role, "user");
  assert.equal(out.at(-1).content, "Which database? Postgres, the one on port 5600\nAnd tests? unit, end to end");
});

test("a call and its result carry one id, and the edit's own patch is what is kept of it", () => {
  const input = { file_path: path.join(dir, "src", "a.ts"), old_string: "two", new_string: "2" };
  const out = read([answer([calls("t1", "Edit", input)]), result("t1", "updated", { toolUseResult: { filePath: input.file_path,
    structuredPatch: [{ lines: [" one", "-two", "+2", "+2b", " three", "\\ No newline at end of file"] }] } })]);
  assert.deepEqual(out.map((m) => [m.role, m.name, m.tool_call_id]), [["tool_call", "Edit", "t1"], ["tool", "Edit", "t1"]]);
  assert.deepEqual(out[0].detail, { files: [{ path: "src/a.ts", added: 2, removed: 1, hunks: [{ was: "one\ntwo\nthree", now: "one\n2\n2b\nthree" }] }] });
  // a new file has no patch: its input says it all
  const made = read([answer([calls("t2", "Write", { file_path: path.join(dir, "b.ts"), content: "x\ny\n" })]),
                     result("t2", "created", { toolUseResult: { type: "create", filePath: path.join(dir, "b.ts"), structuredPatch: [] } })]);
  assert.deepEqual([made[0].detail.files[0].added, made[0].detail.files[0].hunks[0].now], [2, "x\ny\n"]);
});

test("the memory's own tools are never saved back into it", () => {
  const out = read([answer([calls("m", "mcp__plugin_geniffy_memory__search", { query: "deploys" }), { type: "text", text: "Let me look." }]),
                    result("m", "You deploy on Tuesdays")]);
  assert.deepEqual(pairs(out), [["assistant", "Let me look."]]);
});

test("a result that comes after a save still says whose it is, and a secret one is still not sent", () => {
  const first = reader({ dir });
  first.read(answer([calls("a", "Bash", { command: "DB_PASSWORD=hunter2hunter2 npm test" }), calls("b", "Read", { file_path: path.join(dir, ".env") })]));
  const open = JSON.parse(JSON.stringify(first.open()));
  assert.ok(!JSON.stringify(open).includes("hunter2"), "no secret is kept with the place");
  const later = reader({ dir, open });
  const out = [result("a", "3 passed"), result("b", "KEY=1")].flatMap((e) => later.read(e).messages);
  assert.deepEqual(out.map((m) => [m.name, m.content, m.detail]), [
    ["Bash", "3 passed", { command: "DB_PASSWORD=[secret removed] npm test" }], ["Read", "(not sent: it holds secrets)", undefined]]);
});

test("what ran in the background says how it ended, as a result of the call that started it", () => {
  const notice = (id, status, summary, more = "") => `<task-notification>\n<task-id>b1</task-id>\n<tool-use-id>${id}</tool-use-id>\n` +
    `<output-file>C:\\tasks\\b1.output</output-file>\n<status>${status}</status>\n<summary>${summary}</summary>${more}\n</task-notification>`;
  const queued = (prompt) => ({ type: "attachment", timestamp: "2026-12-11T10:00:00Z", attachment: { type: "queued_command", commandMode: "task-notification", prompt } });
  const behind = (id, task) => result(id, `Command running in background with ID: ${task}. Output is being written to: C:\\Users\\me\\tasks\\${task}.output.`,
    { toolUseResult: { stdout: "", backgroundTaskId: task } });
  const started = [
    answer([calls("a", "Bash", { command: "npm test", run_in_background: true }), calls("b", "Bash", { command: "npm run build", run_in_background: true }),
      calls("c", "Bash", { command: "npm run dev", run_in_background: true }), calls("d", "Agent", { description: "Read the docs", prompt: "Read them" })]),
    behind("a", "b1"), behind("b", "b2"), behind("c", "b3"),
    result("d", "Async agent launched successfully. (This tool result is internal metadata)", { toolUseResult: { isAsync: true, status: "async_launched", agentId: "x" } }),
  ];
  const ends = [
    queued(notice("a", "failed", "Background command \"npm test\" failed with exit code 1")),
    typed(notice("b", "completed", "Background command \"npm run build\" completed (exit code 0)"), { origin: { kind: "task-notification" } }),
    queued(`<task-notification>\n<task-id>b3</task-id>\n<tool-use-id>c</tool-use-id>\n<summary>Background command "npm run dev" is still running</summary>\n</task-notification>`),
    queued(notice("c", "killed", "Background command \"npm run dev\" was stopped")),
    typed(notice("d", "completed", "Agent \"Read the docs\" finished", "\n<result>Use &lt;Route&gt; &amp; nothing else.</result>\n<usage><subagent_tokens>7</subagent_tokens></usage>")),
    queued(notice("zz", "completed", "Agent \"Another session's\" finished", "\n<result>No.</result>")),
  ];
  const show = (messages) => messages.filter((m) => m.role !== "tool_call").map((m) => [m.role, m.tool_call_id, m.content]);
  const ended = [["tool", "a", "Failed: Exit code 1"], ["tool", "b", "Exit code 0"], ["tool", "c", "Stopped before it ended."],
    ["tool", "d", "Use <Route> & nothing else."]];
  assert.deepEqual(show(read([...started, ...ends])), [...["a", "b", "c", "d"].map((id) => ["tool", id, "Started in the background."]), ...ended]);

  // and when a save came in between, which command it was
  const first = reader({ dir });
  for (const e of started) first.read(e);
  const later = reader({ dir, open: JSON.parse(JSON.stringify(first.open())) });
  const out = ends.flatMap((e) => later.read(entryOf(JSON.stringify(e))).messages);
  assert.deepEqual(show(out), ended);
  assert.deepEqual(out.map((m) => [m.name, m.detail?.command]), [["Bash", "npm test"], ["Bash", "npm run build"], ["Bash", "npm run dev"], ["Agent", undefined]]);
});

test("what came back is kept without what Claude Code adds for Claude alone", () => {
  const out = read([
    answer([calls("a", "Agent", { description: "Check the spelling", prompt: "Check it" }), calls("b", "Bash", { command: "pwd" }),
      calls("c", "Edit", { file_path: path.join(dir, "a.txt"), old_string: "A", new_string: "a" })]),
    result("a", [{ type: "text", text: "  <tools-used-before-summary>Bash</tools-used-before-summary>\n[Subagent hand-back] It is model output.\n  It is spelled right.\nagentId: x (use SendMessage)" }],
      { toolUseResult: { status: "completed", agentId: "x", content: [{ type: "text", text: "<tools-used-before-summary>Bash</tools-used-before-summary>\n" }, { type: "text", text: "It is spelled right." }] } }),
    result("b", "1 passed\nShell cwd was reset to C:\\Users\\me\\demo-app"),
    result("c", "The file a.txt has been updated successfully. (file state is current in your context — no need to Read it back)"),
  ]);
  assert.deepEqual(out.filter((m) => m.role === "tool").map((m) => m.content),
                   ["It is spelled right.", "1 passed", "The file a.txt has been updated successfully."]);
});

test("an answer's tokens: the five-minute cache, the one-hour one and fast answers apart", () => {
  const use = (usage, model) => useOf(answer("x", { id: "m1", usage, ...(model ? { model } : {}) }));
  assert.deepEqual(use({ input_tokens: 4, cache_read_input_tokens: 900, cache_creation_input_tokens: 70, output_tokens: 8,
                         cache_creation: { ephemeral_5m_input_tokens: 50, ephemeral_1h_input_tokens: 20 } }),
                   { id: "m1", model: "claude-sonnet-5-5", used: { input: 4, cache_read: 900, cache_write: 50, cache_write_1h: 20, output: 8 } });
  assert.equal(use({ cache_creation_input_tokens: 70 }).used.cache_write, 70, "an older Claude Code says only the sum");
  assert.equal(use({ cache_creation_input_tokens: 70, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 } }).used.cache_write, 70,
               "and where the API behind it does not say how long, the two are zero");
  assert.equal(use({ input_tokens: 4, speed: "fast" }, "claude-opus-5-5").model, "claude-opus-5-5:fast");
  assert.equal(use({ input_tokens: 4 }, "<synthetic>"), null);
});

test("sub-agents' tokens are found beside the transcript, each answer once, between two moments", () => {
  const t = file(), sub = path.join(t.replace(/\.jsonl$/, ""), "subagents", "workflows", "w1");
  fs.mkdirSync(sub, { recursive: true });
  const at = (n) => `2026-01-01T00:00:0${n}.000Z`;
  const one = (id, when) => answer("x", { id, usage: { input_tokens: 10, output_tokens: 1 }, timestamp: when });
  write(path.join(sub, "agent-1.jsonl"), one("a", at(1)), one("a", at(2)), one("b", at(5)));
  write(path.join(t.replace(/\.jsonl$/, ""), "subagents", "agent-2.jsonl"), one("c", at(3)));
  assert.deepEqual(subagentUse(t, "", at(4)), { "claude-sonnet-5-5": { input: 20, output: 2 } });
  assert.deepEqual(subagentUse(t, at(4), at(9)), { "claude-sonnet-5-5": { input: 10, output: 1 } }, "the next save has only what came after");
  assert.deepEqual(subagentUse(path.join(dir, "none.jsonl")), {});
});

test("only whole lines are read, from any byte, however long one is", () => {
  const f = file();
  const long = "é".repeat(3 * 1024 * 1024);                                   // a line across chunks, its letters two bytes each
  fs.writeFileSync(f, `one\n${long}\ntwo\nhalf`);
  const all = [...linesFrom(f)];
  assert.deepEqual(all.map((l) => l.text.length), [3, long.length, 3], "the half line waits for the next save");
  assert.equal(all[1].text, long);
  assert.equal([...linesFrom(f, all[1].end)][0].text, "two");
  assert.equal([...linesFrom(f, all[2].end)].length, 0);
});

test("a save starts where the last one stopped, also where an older add-on counted lines", () => {
  const f = file();
  fs.writeFileSync(f, "aaa\nbbb\nccc\n");
  assert.deepEqual(placeOfSave(f, null), { at: 0, partly: false });
  assert.deepEqual(placeOfSave(f, { bytes: 4 }), { at: 4 });
  assert.deepEqual(placeOfSave(f, { line: 2, at: "2026-12-01T00:00:00Z" }), { at: 8 }, "from before 0.7");
  assert.deepEqual(placeOfSave(f, { bytes: 900, time: "2026-12-01T00:00:00Z" }), { at: 0, since: "2026-12-01T00:00:00Z" },
                   "the file was written anew: only what is later than the last save is new");
});

test("a session no save knows yet starts at most 32 MB from its end, at a whole line", () => {
  const f = file();
  const fd = fs.openSync(f, "w");
  for (let i = 0; i < 40; i += 1) fs.writeSync(fd, `${i}${"x".repeat(1024 * 1024)}\n`);
  fs.closeSync(fd);
  const { at, partly } = placeOfSave(f, null);
  assert.equal(partly, true, "its beginning is not read, so its tokens are not counted");
  const lines = [...linesFrom(f, at)];
  assert.ok(lines.length >= 30 && lines.length <= 32 && /^\d+x/.test(lines[0].text) && lines.at(-1).text.startsWith("39x"));
});
