// What a skill names is looked for before a session: gone means that none of it is there any more.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { missingOnDisk } from "../plugin/scripts/skills.mjs";

test("a skill's code counts as gone only when nothing it names is left, committed or not", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "geniffy-check-"));
  const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  const put = (file, text) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };
  try {
    git("init", "-q");
    put("src/dates.ts", "export const today = () => clock.today();\n");
    put(".gitignore", "dist/\n");
    git("add", ".");
    git("-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-q", "-m", "first");
    put("app/orders/page.tsx", "export const total = () => sumOfLines();\n");       // written, not committed yet
    put("node_modules/left/pad.js", "export const padLeftWith = 1;\n");             // and nobody told git to ignore these
    const gone = async (mentions) => await missingOnDisk(mentions, dir);
    assert.deepEqual(await gone({ files: ["src/dates.ts"], symbols: ["oldClock()"] }), [], "one name its own fix took out");
    assert.deepEqual(await gone({ files: ["src/old.ts", "src/dates.ts"] }), [], "one file renamed");
    assert.deepEqual(await gone({ files: ["src/old.ts"], symbols: ["clock.today()"] }), [], "its file moved, its code there");
    assert.deepEqual(await gone({ files: ["page.tsx"] }), [], "a file not committed yet, named without its folder");
    assert.deepEqual(await gone({ files: ["orders/page.tsx"] }), [], "and with a part of it");
    assert.deepEqual(await gone({ files: ["orders/"] }), [], "a folder");
    assert.deepEqual(await gone({ symbols: ["sumOfLines()"] }), [], "a name in a file not committed yet");
    assert.deepEqual(await gone({ files: ["src/old.ts"], symbols: ["oldClock()"] }), ["src/old.ts", "oldClock()"], "all of it gone");
    assert.deepEqual(await gone({ symbols: ["padLeftWith"] }), ["padLeftWith"], "a dependency's file is not the project's");
    assert.deepEqual(await gone({ files: ["old.ts", "~/.bashrc", "C:\\Users\\someone\\app.ts", "/etc/hosts", "dist/app.js", "src/**/*.old", "https://example.com/a"],
      symbols: ["ECONNREFUSED", "MSYS_NO_PATHCONV", "OperationalError", "FixtureOutOfDate"], errors: ["FixtureOutOfDate: the fixture is at version 6"] }), [],
    "what can be missing without the code having changed says nothing");
    assert.deepEqual(await missingOnDisk({ files: ["src/old.ts"] }, dir, dir, { until: Date.now() - 1 }), [], "nor does a look with no time left");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
