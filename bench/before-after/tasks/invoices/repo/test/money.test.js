import assert from "node:assert/strict";
import test from "node:test";
import { round2 } from "../src/money.js";

test("round2 rounds to two decimals", () => {
  assert.equal(round2(10.005), 10.01);
  assert.equal(round2(3), 3);
});
