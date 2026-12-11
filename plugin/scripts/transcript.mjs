// What Claude Code wrote to a session's transcript: who said what, every tool call with what came back, the lines each
// edit changed, and the tokens each answer used. Every Geniffy add-on has its own transcript.mjs, with the same five
// things in it for save.mjs: COUNTS, entryOf, reader, says and subagentUse.
import fs from "node:fs";
import path from "node:path";
import { COMMANDS } from "./lib.mjs";
import { linesFrom } from "./lines.mjs";
import { addUse, editDetail, saidText, toolCall, toolResult } from "./record.mjs";
import { scrub } from "./scrub.mjs";

// the tokens used are in the transcript, so a save says how many
export const COUNTS = true;

// ── a line of it ────────────────────────────────────────────────────────────────────────────────────────
export function entryOf(text) {
  if (!text || !/"type":"(?:user|assistant|queued_command)"/.test(text)) return null;
  let e;
  try {
    e = JSON.parse(text);
  } catch {
    return null;
  }
  if (e?.type === "attachment") return typedMeanwhile(e);
  return (e?.type === "user" || e?.type === "assistant") && e.message ? e : null;
}

// What came in while Claude was still working is written as an attachment to the turn: what the person typed (often a
// correction), and the notice that something in the background ended
function typedMeanwhile(e) {
  const a = e.attachment, mode = a?.commandMode || "prompt";
  if (a?.type !== "queued_command" || !a.prompt || !["prompt", "task-notification"].includes(mode)) return null;
  const origin = a.origin ?? (mode === "prompt" ? undefined : { kind: mode });
  return { ...e, type: "user", origin, isMeta: a.isMeta === true, message: { content: a.prompt } };
}

// What Claude Code puts under the person's name and nobody typed: its own summary of the conversation, the notice that
// a background command ended, another session's words. The task a schedule was given is theirs.
function fromPerson(e) {
  if (e.isCompactSummary || e.isVisibleInTranscriptOnly || e.isSynthetic) return false;
  const kind = typeof e.origin === "string" ? e.origin : e.origin?.kind;
  return !kind || kind === "human" || kind === "channel" ||
    (kind === "task-notification" && e.origin.subkind === "scheduled-trigger");
}

// A command that asks Claude for something (one of the team's, a skill) begins with its message, and what the person
// typed was "/review 123". One Claude Code runs itself (/clear, /model) begins with its name, and is noise.
function typedCommand(text) {
  const name = /^\s*<command-message>[\s\S]*?<command-name>\s*([^<\s]+)/.exec(text)?.[1];
  if (!name || /^\/?geniffy:/.test(name)) return null;
  const words = /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1]?.trim();
  return `/${name.replace(/^\//, "")}${words ? ` ${words}` : ""}`;
}

// What the editor adds around a message, and Claude Code's own lines about slash commands and !commands
const ASIDE = /<(system-reminder|ide_opened_file|ide_selection|ide_diagnostics)>[\s\S]*?<\/\1>/g;
const NOISE = /^\s*<(?:command-name|command-message|command-args|local-command-stdout|local-command-stderr|local-command-caveat|bash-input|bash-stdout|bash-stderr|task-notification)>|^Caveat: The messages below/;

// Geniffy's own memory tools: what they bring back is the memory itself, so it is never saved back into it.
const OWN = /^mcp__plugin_geniffy_memory__|^mcp__geniffy__/;

function blocksText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((b) => (typeof b === "string" ? b : b?.type === "text" ? b.text : b?.type === "image" ? "[image]" : ""))
    .filter(Boolean).join("\n");
}

// A command or an agent sent to the background answers at once, before it has come to anything. How it ended comes
// later, in a notice that names the call: { id, status, says, answer }.
const BEHIND = "Started in the background.";
const wentBehind = (result) => Boolean(result?.backgroundTaskId || result?.isAsync);

function noticesIn(text) {
  return [...text.matchAll(/<task-notification>([\s\S]*?)<\/task-notification>/g)].map(([, n]) => {
    const part = (tag) => {
      const at = n.indexOf(`<${tag}>`), end = n.lastIndexOf(`</${tag}>`);
      const raw = at < 0 || end < at ? "" : n.slice(at + tag.length + 2, end);
      return raw.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&").trim();
    };
    return { id: part("tool-use-id"), status: part("status"), says: part("summary"), answer: part("result") };
  }).filter((n) => n.id && /^(?:completed|failed|killed)$/.test(n.status));
}

// What came back from a call, without what Claude Code adds for Claude alone: the folder it went back to after a
// command, how to carry on with an agent, that a file need not be read again.
function cameBack(content, result) {
  if (result?.agentId && Array.isArray(result.content)) {
    const words = blocksText(result.content).replace(/<tools-used-before-summary>[\s\S]*?<\/tools-used-before-summary>/g, "").trim();
    if (words) return words;
  }
  return blocksText(content).replace(/(?:^|\n)Shell cwd was reset to [^\n]*\s*$/, "")
    .replace(/ *\(file state is current in your context[^)\n]*\)/, "");
}

// What Claude Code says an edit changed, with the lines around it: [{ path, added, removed, hunks }], or null for a
// new file, whose input says it all
function changesMade(result) {
  if (typeof result?.filePath !== "string" || !Array.isArray(result.structuredPatch) || !result.structuredPatch.length) return null;
  let added = 0, removed = 0;
  const hunks = result.structuredPatch.map((h) => {
    const was = [], now = [];
    for (const line of Array.isArray(h?.lines) ? h.lines : []) {
      const sign = line[0], text = line.slice(1);
      if (sign === "\\") continue;                   // "\ No newline at end of file"
      if (sign === "+") added += 1;
      else was.push(text);
      if (sign === "-") removed += 1;
      else now.push(text);
    }
    return { was: was.join("\n"), now: now.join("\n") };
  });
  return [{ path: result.filePath, added, removed, hunks }];
}

// What the person chose when Claude asked them something: each question with their answer, as their own words
function answered(result) {
  const answers = result?.answers;
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return "";
  return Object.entries(answers).map(([q, a]) => `${q.trim()} ${[a].flat().filter((x) => typeof x === "string").join(", ")}`.trim())
    .filter(Boolean).join("\n");
}

// One answer's tokens. Claude Code writes an answer over several lines, each with the same id and the same numbers, so
// the caller counts an id once.
export function useOf(e) {
  const m = e.message, u = m.usage;
  if (e.type !== "assistant" || !u || !m.id || typeof m.model !== "string" || m.model.startsWith("<")) return null;
  // what was written to the cache, by how long it is kept; where nothing says how long, it is the usual five minutes
  const hour = Number(u.cache_creation?.ephemeral_1h_input_tokens) || 0;
  const five = Math.max(Number(u.cache_creation?.ephemeral_5m_input_tokens) || 0, (Number(u.cache_creation_input_tokens) || 0) - hour);
  return { id: m.id, model: u.speed === "fast" ? `${m.model}:fast` : m.model,
           used: { input: u.input_tokens, cache_read: u.cache_read_input_tokens, cache_write: five,
                   cache_write_1h: hour, output: u.output_tokens } };
}

// whether a line is Claude saying these words (spaces made single, as both sides are)
export const says = (e, words) => e.type === "assistant" && [e.message.content].flat()
  .some((b) => String((typeof b === "string" ? b : b?.text) || "").replace(/\s+/g, " ").includes(words));

// Reads a session's lines in order into messages. dir: the session's project folder. open: the calls an earlier save
// sent whose results had not come back yet, by id.
export function reader({ dir, open = {} } = {}) {
  const calls = new Map(Object.entries(open));
  const info = {};

  // a result as it is sent. One whose call went with an earlier save says which command it answers.
  function result(id, call, output, failed) {
    const one = toolResult({ id, name: call.name, input: call.input, output, failed });
    return { ...one, ...(call.quiet && !failed ? { content: call.quiet } : {}),
             ...(call.command ? { detail: { command: call.command } } : {}) };
  }

  // how something in the background ended: the last result of the call that started it
  function* ended(text) {
    for (const n of noticesIn(text)) {
      const call = calls.get(n.id);
      if (!call) continue;
      const code = /\bexit code (\d+)/.exec(n.says)?.[1];
      yield result(n.id, call, n.answer || (n.status === "killed" ? "Stopped before it ended." : code ? `Exit code ${code}` : n.says),
                   n.status === "failed");
    }
  }

  function* user(e) {
    const content = e.message.content;
    const blocks = typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : [];
    for (const b of blocks) {
      if (b?.type === "text") {
        const text = String(b.text || ""), typed = typedCommand(text);
        if (/^\s*<task-notification>/.test(text)) yield* ended(text);
        if (!fromPerson(e)) continue;
        if (!typed && NOISE.test(text)) continue;
        const t = saidText(typed || text.replace(ASIDE, ""));
        if (t) yield { role: "user", content: t };
      } else if (b?.type === "tool_result") {
        const call = calls.get(b.tool_use_id) || { name: "tool" };
        const failed = b.is_error === true, behind = !failed && wentBehind(e.toolUseResult);
        if (!behind) calls.delete(b.tool_use_id);
        if (OWN.test(call.name)) continue;
        const changes = failed ? null : changesMade(e.toolUseResult);
        if (changes && call.message?.detail) call.message.detail = editDetail(changes, dir);
        yield result(b.tool_use_id, call, behind ? BEHIND : cameBack(b.content, e.toolUseResult), failed);
        const chose = call.name === "AskUserQuestion" ? saidText(answered(e.toolUseResult)) : "";
        if (chose) yield { role: "user", content: chose };
      }
    }
  }

  function* assistant(e) {
    // an error of the API, or "No response requested.", under Claude's name: Claude said none of it
    if (e.isApiErrorMessage || e.message.model === "<synthetic>") return;
    const content = e.message.content;
    if (typeof e.message.model === "string") info.model = e.message.model;
    for (const b of Array.isArray(content) ? content : [{ type: "text", text: String(content || "") }]) {
      if (b?.type === "text") {
        const t = saidText(b.text);
        if (t) yield { role: "assistant", content: t };
      } else if (b?.type === "tool_use") {
        const name = b.name || "tool";
        const message = OWN.test(name) ? null : toolCall({ id: b.id, name, input: b.input, dir });
        calls.set(b.id, { name, input: b.input, message });
        if (message) yield message;
      }
    }
  }

  return {
    info,
    read(e) {
      // forkedFrom: a line copied from the session this one was branched from, and saved there
      if (e.isSidechain || e.isMeta || e.forkedFrom) return { messages: [], use: null };
      if (typeof e.gitBranch === "string" && e.gitBranch && e.gitBranch !== "HEAD") info.branch = e.gitBranch;
      if (typeof e.version === "string" && e.version) info.version = e.version;
      const messages = [...(e.type === "user" ? user(e) : assistant(e))];
      if (typeof e.timestamp === "string") for (const m of messages) m.time = e.timestamp;
      return { messages, use: useOf(e) };
    },
    // kept with the place this save stopped at: a result that comes back later still says whose it is, and one that
    // may not be sent is still not sent
    open() {
      return Object.fromEntries([...calls].slice(-50).map(([id, c]) => {
        const quiet = c.quiet || (c.input === undefined ? null : toolResult({ name: c.name, input: c.input, output: "x" }).content);
        const command = c.command || (COMMANDS.has(c.name) && typeof c.input?.command === "string" && scrub(c.input.command).slice(0, 400));
        return [id, { name: c.name, ...(quiet && quiet !== "x" ? { quiet } : {}), ...(command ? { command } : {}) }];
      }));
    },
  };
}

// The tokens the session's sub-agents used between two moments. Each writes its own file beside the transcript, so
// none of it is in there; what they found is, as the result of the call that started them.
export function subagentUse(transcript, since = "", until = "") {
  const total = {};
  const visit = (dir) => {
    let items = [];
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      const p = path.join(dir, item.name);
      if (item.isDirectory()) visit(p);
      else if (item.name.endsWith(".jsonl")) count(p);
    }
  };
  const count = (file) => {
    try {
      if (since && fs.statSync(file).mtimeMs < Date.parse(since)) return;   // nothing new in it
    } catch {
      return;
    }
    const seen = new Set();
    for (const line of linesFrom(file)) {
      const e = entryOf(line.text), use = e && useOf(e);
      if (!use || seen.has(use.id)) continue;
      seen.add(use.id);
      const at = String(e.timestamp || "");
      if ((!since || at > since) && (!until || at <= until)) addUse(total, use.model, use.used);
    }
  };
  visit(path.join(transcript.replace(/\.jsonl$/i, ""), "subagents"));
  return total;
}
