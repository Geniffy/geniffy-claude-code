// /geniffy:logout. Ends this computer's sign-in with Geniffy and deletes it here. The memory itself is
// untouched. 0.9: every sign-in this computer keeps, one for each place (Personal, a team), and where each repository
// saves, so signing in again starts afresh.
import { read } from "./files.mjs";
import { apiKey, discover, fetchWithin, listed, placeName, places, removeFile } from "./lib.mjs";

if (apiKey()) {
  console.log("GENIFFY_API_KEY is set, so there is no sign-in to end here. Unset it to stop using it.");
  process.exit(0);
}
const all = places.signIns();
if (!all.length) {
  console.log("Not signed in to Geniffy on this computer.");
  process.exit(0);
}
try {
  const meta = await discover();
  if (meta.revocation_endpoint) {
    await Promise.all(all.map((s) => {
      const creds = read(s.file);
      return creds?.refresh_token ? fetchWithin(meta.revocation_endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: creds.refresh_token, token_type_hint: "refresh_token", client_id: creds.client_id }),
      }, 8000).catch(() => null) : null;
    }));
  }
} catch {}
places.forget();
removeFile("turns");
console.log(all.length > 1 || all[0].id
  ? `Signed out of Geniffy on this computer, from ${listed(all.map(placeName))}, and nothing more is saved from here.`
  : "Signed out of Geniffy on this computer, and nothing more is saved from here.");
console.log("Your memory itself is unchanged. To see or erase it, open https://geniffy.com/app.");
