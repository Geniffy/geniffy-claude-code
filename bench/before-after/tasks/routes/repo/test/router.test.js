import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SOURCE_HASH } from "../src/generated/routes.js";
import { resolve } from "../src/router.js";

test("paths resolve to their route", () => {
  assert.equal(resolve("/orders/42"), "order");
  assert.equal(resolve("/nowhere"), null);
});

test("the generated routes match routes.json", () => {
  const raw = readFileSync(new URL("../routes/routes.json", import.meta.url));
  assert.equal(SOURCE_HASH, createHash("sha256").update(raw).digest("hex"), "src/generated/routes.js is out of date");
});
