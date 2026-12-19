// What a person installs is whole: the version is the same wherever it is said, every script a hook or a command
// runs is there and loads, the memory server is Geniffy's own over HTTPS, every command says what it does, and
// nothing private (a path on someone's computer, a key) is in what ships. Claude Code's own check of the plugin is
// `claude plugin validate ./plugin` (README, Develop); this test needs nothing but Node.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLUGIN = join(ROOT, "plugin");
const json = (...p) => JSON.parse(readFileSync(join(ROOT, ...p), "utf8"));
const files = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? files(p) : [p];
});

test("the version is the same in the plugin and at the top of the changelog", () => {
  const plugin = json("plugin", ".claude-plugin", "plugin.json");
  const top = readFileSync(join(ROOT, "CHANGELOG.md"), "utf8").match(/^## (\d+\.\d+\.\d+)/m)?.[1];
  assert.match(plugin.version, /^\d+\.\d+\.\d+$/);
  assert.equal(top, plugin.version);
});

test("the marketplace offers the plugin folder, under the plugin's own name", () => {
  const market = json(".claude-plugin", "marketplace.json");
  const plugin = json("plugin", ".claude-plugin", "plugin.json");
  assert.equal(market.plugins.length, 1);
  assert.equal(market.plugins[0].name, plugin.name);
  assert.equal(market.plugins[0].source, "./plugin");
  assert.ok(existsSync(join(PLUGIN, plugin.icon.replace(/^\.\//, ""))), "the icon it names is there");
});

test("every script a hook or a command runs is there, and every script loads", () => {
  const named = new Set();
  const hooks = readFileSync(join(PLUGIN, "hooks", "hooks.json"), "utf8");
  for (const m of hooks.matchAll(/scripts\/([a-z-]+\.mjs)/g)) named.add(m[1]);
  for (const f of readdirSync(join(PLUGIN, "commands"))) {
    for (const m of readFileSync(join(PLUGIN, "commands", f), "utf8").matchAll(/scripts\/([a-z-]+\.mjs)/g)) named.add(m[1]);
  }
  for (const m of readFileSync(join(PLUGIN, ".mcp.json"), "utf8").matchAll(/scripts\/([a-z-]+\.mjs)/g)) named.add(m[1]);
  assert.ok(named.size >= 8, `hooks and commands name ${named.size} scripts`);
  for (const f of named) assert.ok(existsSync(join(PLUGIN, "scripts", f)), `scripts/${f} is named but missing`);
  for (const f of readdirSync(join(PLUGIN, "scripts")).filter((x) => x.endsWith(".mjs"))) {
    const r = spawnSync(process.execPath, ["--check", join(PLUGIN, "scripts", f)], { encoding: "utf8" });
    assert.equal(r.status, 0, `scripts/${f}: ${r.stderr}`);
  }
});

test("the memory server is Geniffy's own, over HTTPS", () => {
  const { mcpServers } = json("plugin", ".mcp.json");
  assert.deepEqual(Object.values(mcpServers).map((s) => s.url), ["https://api.geniffy.com/mcp"]);
});

test("every command and skill says what it does", () => {
  const described = [...readdirSync(join(PLUGIN, "commands")).map((f) => join(PLUGIN, "commands", f)),
    ...files(join(PLUGIN, "skills")).filter((f) => f.endsWith("SKILL.md"))];
  for (const f of described) {
    const head = readFileSync(f, "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] || "";
    assert.match(head, /^description: \S/m, `${relative(ROOT, f)} has no description`);
  }
});

test("nothing private is in what ships: no path on someone's computer, no key", () => {
  const shipped = [...files(PLUGIN), ...files(join(ROOT, ".claude-plugin")), join(ROOT, "README.md"), join(ROOT, "CHANGELOG.md")]
    .filter((f) => !/\.(png|jpg|ico)$/.test(f));
  // a real person's folder; an example's ("/c:/Users/you/app") is fine
  const person = String.raw`(?!(?:you|me|name|user|someone)\b)[a-z][\w.-]*`;
  const private_ = [new RegExp(String.raw`[A-Z]:\\{1,2}Users\\{1,2}${person}`, "i"), new RegExp(`/Users/${person}/`),
    new RegExp(`/home/${person}/`),
    /gnf_(live|test)_[A-Za-z0-9_-]{20,}/, /gme_[A-Za-z0-9]{40,}/, /sk-ant-[A-Za-z0-9_-]{20,}/, /AKIA[0-9A-Z]{16}/,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/];
  for (const f of shipped) {
    const text = readFileSync(f, "utf8");
    for (const re of private_) assert.doesNotMatch(text, re, `${relative(ROOT, f)} holds ${re}`);
  }
});
