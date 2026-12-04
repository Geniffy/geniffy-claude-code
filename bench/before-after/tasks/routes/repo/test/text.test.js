import assert from "node:assert/strict";
import test from "node:test";
import { truncate } from "../src/text.js";

test("truncate keeps short text and cuts long text", () => {
  assert.equal(truncate("short", 10), "short");
  assert.equal(truncate("a long sentence", 6), "a lon…");
});
