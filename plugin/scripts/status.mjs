// /geniffy:status. Whether this computer is signed in, whether saving is on, and what happened last. 0.5: and when
// this folder is one Claude Code was never told to trust, that Geniffy is off in it. 0.7: the add-on's version, and
// whether an edit's lines are sent. 0.9: where this folder saves (Personal or a team) and why there, and the places
// this computer is signed in to.
import {
  aboutPlaces, addonVersion, call, credentials, listed, placeName, places, projectDir, savesInto, signedInAnywhere, state,
  trusted, where, workIn,
} from "./lib.mjs";
import { linesOff } from "./record.mjs";

const dir = projectDir();
if (signedInAnywhere() && !trusted(dir)) {
  console.log("Geniffy is off in this folder: Claude Code was never told to trust it, so nothing is saved or recalled " +
              "here. Open the folder in Claude Code once and trust it, or set GENIFFY_API_KEY on a server or in CI.");
}
if (!signedInAnywhere()) {
  console.log("Not signed in to Geniffy. Run /geniffy:login.");
  process.exit(0);
}

const at = workIn(dir);
const everywhere = () => places.signIns().map(placeName);
// the places this computer is signed in to, when that is more than Personal alone
const signedInTo = () => {
  const all = everywhere();
  if (all.length > 1 || (all.length === 1 && all[0] !== "Personal")) console.log(`Signed in on this computer to ${listed(all)}.`);
};
// why Geniffy is off in this folder, and what ended since the person was last told
const off = (said) => {
  for (const line of said.once) console.log(line);
  if (said.off) console.log(`Geniffy is off in this folder: ${said.off} Run /geniffy:login here to choose where it saves.`);
  signedInTo();
  console.log(`Geniffy for Claude Code ${addonVersion()}.`);
  process.exit(0);
};

if (!credentials()) off(aboutPlaces(at));

let working = true;
try {
  await call("ping", {}, { timeoutMs: 8000 });
} catch (err) {
  working = err.name !== "NotSignedIn" ? null : false;
}
// a team's sign-in Geniffy ended just now (its person left the team): why, and where things stand
if (working === false && !credentials() && signedInAnywhere()) off(aboutPlaces(workIn(dir)));

const creds = credentials() || {};
const s = state();
const canWrite = String(creds.scope || "").includes("memory:write");
const since = String(creds.signed_in_at || "").slice(0, 10);

const who = creds.api_key ? "Using GENIFFY_API_KEY" : `Signed in to Geniffy${since ? ` since ${since}` : ""}`;

console.log(working === false ? (creds.api_key ? "GENIFFY_API_KEY was refused. Check it, or make a new one in the Geniffy app."
    : "The sign-in no longer works. Run /geniffy:login again.")
  : working === null ? `${who}, but Geniffy didn't answer just now.`
  : `${who}, ${canWrite ? "reading and saving" : "reading only"}.`);
// where it saves as the ping left it: a sign-in kept by a plugin from before teams says at its first refresh where it saves
const now = where();
if (!creds.api_key && working !== false && (now.id || everywhere().length > 1)) {
  console.log(`${savesInto(now)}${everywhere().length > 1 ? " To choose another place, run /geniffy:login here." : ""}`);
  signedInTo();
}
console.log(!canWrite ? "Saving: off (this sign-in allows reading only)."
  : s.paused ? "Saving: paused. /geniffy:resume turns it back on."
  : `Saving: on, after every turn${linesOff() ? ", with how many lines an edit changed and never the lines (GENIFFY_EDIT_LINES is off)" : ""}.`);
if (s.last_saved_at) console.log(`Last saved: ${s.last_saved_at.replace("T", " ").slice(0, 16)} UTC, from ${s.last_saved_project}.`);
if (s.last_error) console.log(`Last problem: ${s.last_error}`);
console.log(`Geniffy for Claude Code ${addonVersion()}.`);
