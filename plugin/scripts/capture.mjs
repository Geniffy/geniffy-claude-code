// When Claude finishes a turn (Stop), when an error cuts one off (StopFailure) and when the session ends (SessionEnd):
// what the session gained since its last save is saved to Geniffy whole. What the person and Claude said and every tool
// Claude ran with what came back, secrets removed and long code and output cut short; beside them, for the person's
// Sessions page, the lines each edit changed and the tokens used. Geniffy learns facts only from what was said; the
// tool turns tell it what happened, so the next session can pick up where this one stands. Every turn of a session goes
// into one note for the whole session, under the project it was opened in.
//
// The save itself is a process of its own (save.mjs): the hook hands it over and is done, so Claude Code never waits,
// and closing it (or `claude -p` ending a moment after its answer) does not cut the save off.
import {
  apiKey, canSave, cursorOf, hookInput, keepCursor, placeName, projectDir, readJson, removeFile, trusted, turnFile, workIn,
} from "./lib.mjs";
import { sizeOf } from "./lines.mjs";
import { handOver, underWay } from "./outbox.mjs";

const input = await hookInput();
const event = String(input.hook_event_name || "Stop");
const session = String(input.session_id || "").slice(0, 200);
if (!session) process.exit(0);

let turn = null;
if (event === "Stop") {
  turn = readJson(turnFile(session));
  removeFile(turnFile(session));
}
const dir = projectDir({ cwd: input.cwd || turn?.cwd });
const transcript = input.transcript_path ? String(input.transcript_path) : null;
const at = workIn(dir, { pin: trusted(dir) });

if (!canSave() || !trusted(dir)) {
  // paused, signed out, allowed to read only, or a folder Claude Code was never told to trust: what happened meanwhile
  // is never sent, not even later
  const size = transcript ? sizeOf(transcript) : -1;
  const now = new Date().toISOString();
  if (size >= 0) keepCursor(session, { bytes: Math.max(size, cursorOf(session)?.bytes || 0), after: now, subs: now });
  process.exit(0);
}

// place: where the session saves now, so a save sent later from elsewhere goes there too
const job = await handOver({ session, transcript, dir, cwd: input.cwd, event, last: input.last_assistant_message, prompts: turn?.prompts,
                             ...(apiKey() ? {} : { place: { id: at.id || null, name: placeName(at) } }) });

// A server or CI may switch the machine off as soon as Claude Code is done, the save with it, so there the end of the
// session waits for it as long as Claude Code lets a hook: 1.5 seconds, or what CLAUDE_CODE_SESSIONEND_HOOKS_TIMEOUT_MS says
if (event === "SessionEnd" && apiKey()) {
  const most = (Number(process.env.CLAUDE_CODE_SESSIONEND_HOOKS_TIMEOUT_MS) || 1500) - 250;
  while (performance.now() < most && underWay(job)) await new Promise((ok) => setTimeout(ok, 40));
}
process.exit(0);
