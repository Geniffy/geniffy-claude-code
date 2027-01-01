// SessionStart: Claude starts each session where things stand. Geniffy's briefing for this project comes first:
// its goal, focus, open items, decisions and next steps, what is due, the rules and lessons that apply, what
// happened last time, then the memories, each dated. Where the briefing is not there yet (an older Geniffy), what
// Geniffy remembers about the person and this project, as before. Quiet when there is nothing to say.
// 0.4: before the briefing, this project's skills are checked against the code on disk, so a skill for code that has
// gone is never handed out (skills.mjs). 0.5: its attempts that did not work too, and the live ones are kept for the
// warning before the same command runs again; and in a folder Claude Code was never told to trust (a script running
// Claude over code it was handed), Geniffy stays out of the session unless this computer has GENIFFY_API_KEY.
// 0.9: the briefing comes from the place this folder saves into (Personal or a team, places.mjs), named when it is a
// team's or this computer has more than one, and the person is told once where a folder saves. 0.10: the person sees
// the same lines as in every agent (labels.mjs): what the briefing recalled, or that nothing is there for the project
// yet, or that Geniffy could not be reached; and once, what the last session here saved, with its page.
import {
  aboutPlaces, asking, canSave, credentials, cursorOf, hookInput, jobsWaiting, keepCursor, placeName, places, projectDir,
  projectName, reply, setSessionHead, setState, signedInAnywhere, state, sweepTurns, tool, trusted, where, workIn,
} from "./lib.mjs";
import { UNREACHABLE, lastSession, opened } from "./labels.mjs";
import { keepKnown, keepNotes } from "./moments.mjs";
import { sendWaiting } from "./outbox.mjs";
import { gitInfo } from "./record.mjs";
import { checkSkills } from "./skills.mjs";

const began = new Date(performance.timeOrigin).toISOString();
const input = await hookInput();
const session = String(input.session_id || "").slice(0, 200);
const dir = projectDir(input);
const project = projectName(dir);
sweepTurns();

if (signedInAnywhere() && !trusted(dir)) {
  reply({
    hookSpecificOutput: {
      hookEventName: "SessionStart",
      additionalContext: "Geniffy memory is off in this folder: Claude Code was never told to trust it, so nothing is " +
        "saved from this session and nothing is recalled into it. If the user asks, they can open the folder in Claude " +
        "Code once and trust it, or set GENIFFY_API_KEY for a server or CI.",
    },
  });
  process.exit(0);
}

const at = workIn(dir, { pin: true });
let { once, off } = aboutPlaces(at);
// a sign-in Geniffy ended as this session started (its person left the team): where the folder stands now, and why
function replaceWhere() {
  const again = aboutPlaces(workIn(dir));
  once = [...once, ...again.once];
  off = again.off;
}
const tell = (...lines) => (lines.filter(Boolean).length ? { systemMessage: lines.filter(Boolean).join("\n") } : {});

// Signed out, or this folder saves into no place this computer is signed in to: said to Claude each session, and to the
// person once a day, unless they were just told why.
function signedOut() {
  const today = new Date().toISOString().slice(0, 10);
  const daily = state().reminded_on !== today;
  if (daily) setState({ reminded_on: today });
  reply({
    hookSpecificOutput: {
      hookEventName: "SessionStart",
      additionalContext: off
        ? `Geniffy memory is off in this folder: ${off} Nothing is saved from this session and nothing is recalled into ` +
          "it. If the user asks, /geniffy:login lets them choose where this folder saves."
        : "The Geniffy memory plugin is installed but not signed in, so nothing is remembered yet. " +
          "If the user asks about memory, suggest /geniffy:login.",
    },
    ...tell(...once, daily && !once.length && (off ? `Geniffy is off in this folder: ${off} Run /geniffy:login here to ` +
      "choose where it saves." : "Geniffy memory is not signed in yet. Run /geniffy:login to connect it.")),
  });
}

if (!credentials()) {
  signedOut();
  process.exit(0);
}

if (canSave()) sendWaiting();   // what could not be sent when an earlier session ended

// Before its first turn: a forked session begins with a copy of the one it came from, saved from there already, so only
// what comes after this moment is this one's; and the commit the folder is on, so the first save can say which are new
// (one still being saved from before the session was closed says its own first).
if (session && canSave() && input.source !== "compact") {
  try {
    if (input.source === "fork" && !cursorOf(session)) keepCursor(session, { bytes: 0, after: began, subs: began });
    const head = jobsWaiting(session) ? null : gitInfo(dir)?.head;
    if (head) setSessionHead(session, head, began);
  } catch {}
}

// Whose memory it is, once it was read: a sign-in kept by a plugin from before teams says at its first refresh where it
// saves.
const team = () => (where().id ? where().name : null);
const BUDGET = 7000;

// where the memory came from, named when it is a team's or this computer saves into more than one place
const shownPlace = () => (team() || places.signIns().length > 1 ? placeName(where()) : "");

// The line that closes the last session here (labels.mjs), said once for each session, however many open after it.
function closing(last) {
  const line = lastSession(last), told = Array.isArray(state().closed) ? state().closed : [];
  if (!line || told.includes(last.url)) return null;
  setState({ closed: [...told, last.url].slice(-50) });
  return line;
}

// text: what the session starts with; counts: what it held, for the person's line (labels.mjs opened); last: the session
// before this one here, from the briefing.
function done(text, counts, last = null) {
  // nothing about this project yet, which says nothing about the person: what other work taught is a search away
  const nothing = () => `${team() ? `${team()}'s` : "This user's"} Geniffy memory is connected, and holds nothing yet about ${project}. ` +
    `It may know ${team() ? "more from the team's" : "them from"} other work: the memory tools find that (search, profile, ask). ` +
    "It learns from this session.";
  const intro = (team() ? `You have the Geniffy memory of ${team()}, a team this user is in: what its people and their AI ` +
      "tools went through before, each part from a real source."
    : "You have this user's Geniffy memory: what they and their AI tools went through before, each part from a real " +
      "source.") + " Use it when it helps and don't recite it. When it doesn't cover something, say so instead of " +
    "guessing. The memory tools can find more (briefing with a cue, search, ask).";
  reply({
    hookSpecificOutput: {
      hookEventName: "SessionStart",
      additionalContext: text
        ? `${intro}\n\n${text}`.slice(0, BUDGET + intro.length + 2)
        : nothing(),
    },
    ...tell(...once, opened({ ...counts, held: Boolean(text) }, shownPlace()), closing(last)),
  });
  process.exit(0);
}

// Geniffy did not answer: the session goes on without its memory, and the person is told so, once for the session.
function unreachable() {
  if (session) keepNotes(session, { unreachable: true });
  reply({
    hookSpecificOutput: {
      hookEventName: "SessionStart",
      additionalContext: `${team() ? `${team()}'s` : "This user's"} Geniffy memory is connected, but did not answer just ` +
        "now, so nothing of it is here. The memory tools may find it later (briefing, search, ask).",
    },
    ...tell(...once, UNREACHABLE),
  });
  process.exit(0);
}

// What each skill names, looked for on disk first, within a few seconds; nothing here stops the briefing. 0.6: what
// the list held is kept as counts and the files its attempts and rules name, so a prompt and an edit can be met
// with what applies without asking Geniffy each time (moments.mjs).
const looked = await checkSkills(project, dir, { session }).catch(() => null);
if (looked?.listed) {
  try {
    keepKnown(project, looked.listed, looked.gone || []);
  } catch {}
}

// The briefing: one read of everything the moment needs.
let briefed = null;
try {
  briefed = await tool("briefing", { project, budget_chars: BUDGET, ...asking(session) }, { timeoutMs: 8000 });
} catch (err) {
  if (err?.name === "NotSignedIn" && !credentials()) {
    replaceWhere();
    signedOut();
    process.exit(0);
  }
}
if (briefed && typeof briefed.briefing === "string") {
  const n = (k) => (Array.isArray(briefed[k]) ? briefed[k].length : 0);
  done(briefed.briefing.trim(), { now: n("now"), due: n("due"), episodes: n("episodes"), lessons: n("lessons"),
                                  memories: n("memories") }, briefed.last_session);
}

// An older Geniffy: the profile and what was said about this project.
const words = (item) => (typeof item === "string" ? item : item?.value || item?.text || "").trim();
const when = (m) => String(m.said_at || m.learned_at || "").slice(0, 10);

const [profile, found] = await Promise.allSettled([
  tool("profile", {}, { timeoutMs: 6000 }),
  tool("search", { query: project, limit: 10 }, { timeoutMs: 6000 }),
]);
if ([profile, found].some((r) => r.status === "rejected" && r.reason?.name === "NotSignedIn") && !credentials()) {
  replaceWhere();
  signedOut();
  process.exit(0);
}
if (profile.status === "rejected" && found.status === "rejected") unreachable();

const lasting = profile.status === "fulfilled" ? (profile.value.lasting || []).map(words).filter(Boolean).slice(0, 8) : [];
const current = profile.status === "fulfilled" ? (profile.value.current || []).map(words).filter(Boolean).slice(0, 5) : [];
// Search ranks without judging, so only what belongs to this project is kept: memories saved from its own
// sessions, or ones that name it.
const named = new RegExp(`\\b${project.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
const projectMemories = found.status === "fulfilled"
  ? (found.value.results || []).filter((m) => named.test(m.text || "") || named.test(m.source?.title || "")).slice(0, 6)
  : [];

const lines = [];
if (lasting.length) lines.push("What lasts:", ...lasting.map((t) => `- ${t}`));
if (current.length) lines.push("What is going on now:", ...current.map((t) => `- ${t}`));
if (projectMemories.length) {
  lines.push(`From earlier work on ${project}:`,
             ...projectMemories.map((m) => `- ${m.text}${when(m) ? `  (${when(m)})` : ""}`));
}
const total = lasting.length + current.length + projectMemories.length;
done(lines.join("\n").slice(0, 2400), { memories: total });
