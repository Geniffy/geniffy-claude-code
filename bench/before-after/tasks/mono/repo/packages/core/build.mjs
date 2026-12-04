// Builds dist/ from src/: what other packages import.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
rmSync(join(here, "dist"), { recursive: true, force: true });
mkdirSync(join(here, "dist"));
cpSync(join(here, "src"), join(here, "dist"), { recursive: true });
console.log("built @mono/core into dist/");
