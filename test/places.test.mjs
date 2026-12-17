// 0.9: where sessions are saved when the person is in a team. One sign-in for each place (Personal, a team), chosen on
// Geniffy's approval screen; each repository saves into one place, chosen there, or worked out the first time it is
// used and kept; a team's sign-in that ends is said once and saves nothing more; and a save goes where its session went.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { ownerFrom, repoOf } from "../plugin/scripts/places.mjs";
import { jobs, repo, run, settled, setup, signIn } from "./world.mjs";

const PERSONAL = { id: null, name: "Personal" };
const ACME = { id: "t_acme00000000000001", name: "Acme" };
const GLOBEX = { id: "t_globex000000000001", name: "Globex" };

// Signs in from a folder as a person would, choosing `place` on the approval screen.
function login(world, cwd, place) {
  world.fake.s.place = place;
  let opened = false;
  return run("login.mjs", {
    env: world.env, cwd,
    onStdout: (out) => {
      const m = out.match(/https?:\/\/\S+\/oauth\/authorize\S+/);
      if (m && !opened) {
        opened = true;
        fetch(m[0]).catch(() => {});
      }
    },
  });
}

let sessions = 0;
async function start(world, dir) {
  const { out } = await run("session-start.mjs", { env: world.env, input: { cwd: dir, source: "startup", session_id: `s${++sessions}` } });
  return out ? JSON.parse(out) : {};
}

// a turn in a folder: a prompt, then Claude's answer, saved when the turn ends
async function turn(world, dir, words) {
  const session = `t${++sessions}`;
  const p = await run("prompt.mjs", { env: world.env, input: { session_id: session, cwd: dir, prompt: words } });
  await run("capture.mjs", { env: world.env, input: { session_id: session, cwd: dir, last_assistant_message: "Noted, and done." } });
  return p.out ? JSON.parse(p.out) : {};
}

// where each call of a tool went: [project, place]
const went = (fake, name) => fake.s.into.filter((c) => c.name === name).map((c) => [c.project, c.place]);

function folders() {
  const notes = repo("notes-");
  notes.git("remote", "set-url", "origin", "git@github.com:mira/notes.git");
  const shipments = repo("shipments-");                   // https://…@github.com/acme/shipments
  const billing = repo("billing-");
  billing.git("remote", "set-url", "origin", "https://github.com/acme/billing.git");
  const api = repo("api-");
  api.git("remote", "set-url", "origin", "ssh://git@github.com:22/Acme/api.git");
  const loose = fs.mkdtempSync(path.join(os.tmpdir(), "loose-"));
  return { notes, shipments, billing, api, loose };
}

const name = (r) => path.basename(r.dir || r);

test("each repository saves where it was chosen, its owner's others follow, and a new one is told where it saves", async () => {
  const world = await setup();
  const { fake, home, env } = world;
  const f = folders();
  try {
    // Signed in to Personal from a side project: nothing about places, there is only the one.
    const own = await login(world, f.notes.dir, PERSONAL);
    assert.equal(own.code, 0, own.out);
    assert.doesNotMatch(own.out, /This folder saves into/);
    assert.ok(fs.existsSync(path.join(home, "credentials.json")), "Personal's sign-in is where it always was");
    const first = await start(world, f.billing.dir);       // a work repository, used before there was a team
    assert.equal(first.systemMessage, "Geniffy recalled 2 memories for this session.", "one place: nothing new is said");

    // Signed in to Acme from a work repository: it saves there, and so does the other one of github.com/acme.
    const team = await login(world, f.shipments.dir, ACME);
    assert.equal(team.code, 0, team.out);
    assert.match(team.out, new RegExp(`This folder saves into Acme\\. So do your other github\\.com/acme repositories on ` +
      `this computer: ${name(f.billing)}\\.`));
    assert.match(team.out, /Signed in on this computer to Personal and Acme\./);
    assert.ok(fs.existsSync(path.join(home, "places", `${ACME.id}.json`)));

    const billing = await start(world, f.billing.dir);
    assert.equal(billing.systemMessage, "Geniffy recalled 2 memories from Acme for this session.");
    assert.match(billing.hookSpecificOutput.additionalContext, /^You have the Geniffy memory of Acme, a team this user is in/);
    assert.deepEqual(went(fake, "profile").at(-1), [undefined, ACME.id], "the briefing came from Acme");

    // A repository of the same owner, never used: Acme, said once. One outside git: Personal, said once too.
    const api = await start(world, f.api.dir);
    assert.equal(api.systemMessage, "Geniffy saves this folder into Acme, like your other github.com/acme repositories. " +
      "To choose another place, run /geniffy:login here.\nGeniffy recalled 2 memories from Acme for this session.");
    assert.equal((await start(world, f.api.dir)).systemMessage, "Geniffy recalled 2 memories from Acme for this session.");
    const loose = await start(world, f.loose);
    assert.match(loose.systemMessage, /^Geniffy saves this folder into Personal\. To save it into Acme instead, run \/geniffy:login here and choose it\.\n/);
    assert.match((await start(world, f.notes.dir)).systemMessage, /from Personal for this session\.$/);

    // Each turn is saved where its folder saves.
    await turn(world, f.shipments.dir, "We ship on Tuesdays from the Acme repo.");
    await turn(world, f.notes.dir, "My notes app syncs every night at two.");
    await turn(world, path.join(f.billing.dir, "src"), "Invoices go out on the first of the month.");   // a folder inside
    assert.deepEqual(went(fake, "remember"), [[name(f.shipments), ACME.id], [name(f.notes), null], ["src", ACME.id]]);
    // and a command that fails asks the folder's place for the fixes it learned
    await run("recall.mjs", { env, input: { session_id: "r1", cwd: f.shipments.dir, tool_name: "Bash", tool_use_id: "c1",
                                            tool_input: { command: "npm test" }, error: "Error: connect ECONNREFUSED 127.0.0.1:5432" } });
    assert.deepEqual(went(fake, "skills").at(-1), [name(f.shipments), ACME.id]);

    // Status says where this folder saves, and why there.
    const status = await run("status.mjs", { env, cwd: f.shipments.dir });
    assert.match(status.out, /This folder saves into Acme: you chose it here\. To choose another place, run \/geniffy:login here\./);
    assert.match(status.out, /Signed in on this computer to Personal and Acme\./);
    assert.match((await run("status.mjs", { env, cwd: f.api.dir })).out, /This folder saves into Acme\./);

    // Signing in to Acme again keeps one sign-in for it: the one before is ended at Geniffy.
    const was = JSON.parse(fs.readFileSync(path.join(home, "places", `${ACME.id}.json`), "utf8"));
    assert.equal((await login(world, f.shipments.dir, ACME)).code, 0);
    assert.deepEqual(fake.s.revoked.at(-1), { token: was.refresh_token, token_type_hint: "refresh_token", client_id: was.client_id });
    assert.deepEqual(fs.readdirSync(path.join(home, "places")), [`${ACME.id}.json`]);

    // Choosing Personal in a work repository moves only that one: the others keep Acme, which was chosen.
    const moved = await login(world, f.billing.dir, PERSONAL);
    assert.match(moved.out, /This folder saves into Personal\./);
    assert.doesNotMatch(moved.out, /So do your other/);
    await turn(world, f.billing.dir, "Billing is my own experiment now.");
    await turn(world, f.shipments.dir, "Shipments still go out on Tuesdays.");
    assert.deepEqual(went(fake, "remember").slice(-2), [[name(f.billing), null], [name(f.shipments), ACME.id]]);

    // Signing out ends every sign-in and forgets where each repository saves.
    const out = await run("logout.mjs", { env });
    assert.match(out.out, /Signed out of Geniffy on this computer, from Personal and Acme, and nothing more is saved from here\./);
    assert.equal(fake.s.revoked.length, 4, "the two replaced along the way, and the two kept");
    for (const left of ["credentials.json", "places", "projects.json"]) assert.ok(!fs.existsSync(path.join(home, left)), left);
    assert.match((await run("status.mjs", { env, cwd: f.shipments.dir })).out, /Not signed in/);
  } finally {
    await fake.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("a team's sign-in that ends is said once, and its repositories save nothing until a place is chosen", async () => {
  const world = await setup();
  const { fake, home, env } = world;
  const f = folders();
  try {
    await login(world, f.notes.dir, PERSONAL);
    await login(world, f.shipments.dir, ACME);
    fake.s.left.add(ACME.id);                                // she left Acme: its sign-ins are refused, with why

    // Refused mid-session: the prompt's own read is refused, and says so once. The turn is saved nowhere.
    const p = await turn(world, f.shipments.dir, "Is the release still on Tuesday this week?");
    assert.equal(p.systemMessage, "You're no longer in Acme. Sign in again to choose where your agent saves: /geniffy:login.");
    assert.ok(!fs.existsSync(path.join(home, "places", `${ACME.id}.json`)), "the sign-in is gone from this computer");
    const s1 = await start(world, f.shipments.dir);
    assert.equal(s1.systemMessage, "Geniffy is off in this folder: it saves into Acme, and this computer is no longer " +
      "signed in to that team. Run /geniffy:login here to choose where it saves.");
    assert.match(s1.hookSpecificOutput.additionalContext, /^Geniffy memory is off in this folder: it saves into Acme, and this computer is no longer signed in to that team\./);
    const s2 = await start(world, f.shipments.dir);
    assert.equal(s2.systemMessage, undefined, "once a day");
    assert.match(s2.hookSpecificOutput.additionalContext, /off in this folder/);
    await turn(world, f.shipments.dir, "Ship the hotfix tonight, then tell Priya.");
    assert.deepEqual(went(fake, "remember").filter(([, place]) => place === ACME.id), [], "nothing more goes into Acme");
    assert.equal(went(fake, "remember").length, 0, "and nothing goes into Personal instead");

    // Personal goes on as before, and the folder saves into Personal once that is chosen in it.
    assert.match((await start(world, f.notes.dir)).systemMessage, /recalled 2 memories/);
    const again = await login(world, f.shipments.dir, PERSONAL);
    assert.match(again.out, /Signed in to Geniffy\./);
    await turn(world, f.shipments.dir, "From now on this repository is my own fork.");
    assert.deepEqual(went(fake, "remember"), [[name(f.shipments), null]]);
  } finally {
    await fake.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("a refresh refused because its person left the team is said at the next prompt", async () => {
  const world = await setup();
  const { fake, home, env } = world;
  const f = folders();
  try {
    await login(world, f.shipments.dir, ACME);
    const file = path.join(home, "places", `${ACME.id}.json`);
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), expires_at: Date.now() - 1000 }));
    fake.s.left.add(ACME.id);
    assert.deepEqual(JSON.parse((await run("headers.mjs", { env, cwd: f.shipments.dir })).out), {});
    assert.ok(!fs.existsSync(file));
    const said = await turn(world, f.shipments.dir, "Did the nightly export run?");
    assert.equal(said.systemMessage, "You're no longer in Acme. Sign in again to choose where your agent saves: /geniffy:login.");
    assert.equal((await turn(world, f.shipments.dir, "And the weekly one?")).systemMessage, undefined, "said once");
    assert.match((await run("status.mjs", { env, cwd: f.shipments.dir })).out, /Not signed in/, "no other place on this computer");
  } finally {
    await fake.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("a save goes where its session went, whichever folder sends it later", async () => {
  const world = await setup();
  const { fake, home } = world;
  const f = folders();
  try {
    await login(world, f.notes.dir, PERSONAL);
    await login(world, f.shipments.dir, ACME);
    fake.s.refuseAfter = 0;                                  // the network goes as the turn ends
    await turn(world, f.shipments.dir, "The customs form changed this week, use v2.");
    const waiting = jobs(home);
    assert.equal(waiting.length, 1);
    assert.deepEqual(waiting[0].job.place, ACME);
    fake.s.refuseAfter = null;
    assert.equal((await login(world, f.shipments.dir, PERSONAL)).code, 0);   // the folder saves into Personal from now on
    await start(world, f.notes.dir);                         // a Personal folder sends what was left
    await settled(home);
    assert.equal(fake.s.remembered.length, 1);
    assert.deepEqual([...new Set(went(fake, "remember").map(([project, place]) => `${project} ${place}`))],
                     [`${name(f.shipments)} ${ACME.id}`], "tried twice, both times into Acme");
  } finally {
    await fake.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("signed in to two teams and not to Personal, a folder no one chose for waits", async () => {
  const world = await setup();
  const { fake, home, env } = world;
  const f = folders();
  try {
    await login(world, f.shipments.dir, ACME);
    const globex = repo("globex-");
    globex.git("remote", "set-url", "origin", "git@gitlab.com:globex/site.git");
    await login(world, globex.dir, GLOBEX);
    const s = await start(world, f.loose);
    assert.equal(s.systemMessage, "Geniffy is off in this folder: this computer is signed in to Acme and Globex, and no " +
      "place was chosen for this folder. Run /geniffy:login here to choose where it saves.");
    await turn(world, f.loose, "Nothing here should go to either company.");
    assert.equal(went(fake, "remember").length, 0);
    assert.match((await run("status.mjs", { env, cwd: f.loose })).out, /Geniffy is off in this folder: .*\nSigned in on this computer to Acme and Globex\./s);
    await turn(world, f.billing.dir, "Billing runs on the first.");   // github.com/acme, never used: Acme's
    assert.deepEqual(went(fake, "remember"), [[name(f.billing), ACME.id]]);
  } finally {
    await fake.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("a sign-in from an add-on before teams counts as Personal until Geniffy says where it saves", async () => {
  const world = await setup();
  const { fake, home, env } = world;
  const f = folders();
  try {
    signIn(fake, home);                                      // credentials.json, with no place in it
    fake.s.refresh.set("gnf_rt_test", { family: "old", used: false });
    fake.s.placeOf.set("old", ACME);                         // signed in to Acme with 0.8, after Geniffy had teams
    await start(world, f.notes.dir);
    assert.ok(!fs.existsSync(path.join(home, "projects.json")), "not placed until it is known where it saves");
    const expire = (h) => {
      const c = JSON.parse(fs.readFileSync(path.join(h, "credentials.json"), "utf8"));
      fs.writeFileSync(path.join(h, "credentials.json"), JSON.stringify({ ...c, expires_at: Date.now() - 1000 }));
    };
    expire(home);
    const s = await start(world, f.notes.dir);              // its first read refreshes the sign-in, and Geniffy says where
    assert.ok(!fs.existsSync(path.join(home, "credentials.json")), "it was Acme's all along");
    assert.equal(JSON.parse(fs.readFileSync(path.join(home, "places", `${ACME.id}.json`), "utf8")).place.name, "Acme");
    assert.match(s.hookSpecificOutput.additionalContext, /^You have the Geniffy memory of Acme, a team this user is in/, "named as read");
    assert.match(s.systemMessage, /from Acme for this session\./);

    // status, whose ping is the first read: it says the place the ping found
    const later = await setup();
    try {
      signIn(later.fake, later.home);
      later.fake.s.refresh.set("gnf_rt_test", { family: "old", used: false });
      later.fake.s.placeOf.set("old", ACME);
      expire(later.home);
      const status = (await run("status.mjs", { env: later.env, cwd: f.notes.dir })).out;
      assert.match(status, /reading and saving\.\nThis folder saves into Acme\.\nSigned in on this computer to Acme\.\n/);
      // and the MCP headers, refreshed in the same way
      signIn(later.fake, later.home);
      later.fake.s.refresh.set("gnf_rt_test", { family: "older", used: false });
      later.fake.s.placeOf.set("older", GLOBEX);
      expire(later.home);
      await run("headers.mjs", { env: later.env, cwd: f.notes.dir });
      assert.ok(fs.existsSync(path.join(later.home, "places", `${GLOBEX.id}.json`)) && !fs.existsSync(path.join(later.home, "credentials.json")));
    } finally {
      await later.fake.close();
      fs.rmSync(later.home, { recursive: true, force: true });
    }

    // and one refreshed by a Geniffy from before teams is Personal
    const old = await setup();
    try {
      signIn(old.fake, old.home);
      old.fake.s.refresh.set("gnf_rt_test", { family: "f", used: false });
      const c = JSON.parse(fs.readFileSync(path.join(old.home, "credentials.json"), "utf8"));
      fs.writeFileSync(path.join(old.home, "credentials.json"), JSON.stringify({ ...c, expires_at: Date.now() - 1000 }));
      await run("headers.mjs", { env: old.env, cwd: f.notes.dir });
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(old.home, "credentials.json"), "utf8")).place, PERSONAL);
    } finally {
      await old.fake.close();
      fs.rmSync(old.home, { recursive: true, force: true });
    }
  } finally {
    await fake.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("who a repository belongs to, and which repository a folder is in", () => {
  for (const [url, owner] of [
    ["https://x-access-token:s3cr3t@github.com/Acme/shipments.git", "github.com/acme"],
    ["git@github.com:acme/app.git", "github.com/acme"],
    ["ssh://git@ghe.acme.io:2222/platform/app.git", "ghe.acme.io/platform"],
    ["https://gitlab.com/acme/team/sub/app.git", "gitlab.com/acme"],
    ["https://dev.azure.com/acme/Project/_git/app", "dev.azure.com/acme"],
    ["git@ssh.dev.azure.com:v3/acme/Project/app", "ssh.dev.azure.com/acme"],
    ["https://github.com/acme", null],
    ["/srv/git/app.git", null],
    ["C:\\code\\app", null],
    ["file:///srv/git/app.git", null],
    ["", null],
  ]) assert.equal(ownerFrom(url), owner, url);

  const r = repo("rooted-");
  const real = (p) => fs.realpathSync.native(p);
  assert.equal(real(repoOf(path.join(r.dir, "tests", "fixtures"))), real(r.dir), "a folder inside is its repository");
  const tree = path.join(os.tmpdir(), `tree-${process.pid}-${Date.now()}`);
  execFileSync("git", ["worktree", "add", "-q", tree], { cwd: r.dir, stdio: "ignore" });
  assert.equal(real(repoOf(tree)), real(r.dir), "a worktree is the repository it was made from");
  const loose = fs.mkdtempSync(path.join(os.tmpdir(), "loose-"));
  assert.equal(repoOf(loose), path.resolve(loose), "a folder outside git is its own");
});
