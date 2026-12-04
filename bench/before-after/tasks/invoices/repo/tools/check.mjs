// The house rules for src/, run in CI: H1 and D2 (tools/RULES.md says what they mean).
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const header = readFileSync(join(root, "tools", "HEADER"), "utf8").trim();
let failures = 0;
for (const name of readdirSync(join(root, "src")).filter((f) => f.endsWith(".js"))) {
  const lines = readFileSync(join(root, "src", name), "utf8").split(/\r?\n/);
  if (lines[0].trim() !== header) {
    console.error(`check: src/${name}: H1`);
    failures++;
  }
  lines.forEach((line, i) => {
    const m = line.match(/^export function (\w+)/);
    if (m && !(lines[i - 1] || "").trim().endsWith("*/")) {
      console.error(`check: src/${name}: D2 ${m[1]}`);
      failures++;
    }
  });
}
if (failures) {
  console.error(`check: ${failures} problem${failures === 1 ? "" : "s"}`);
  process.exit(1);
}
console.log("check: ok");
