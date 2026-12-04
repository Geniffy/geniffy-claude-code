import assert from "node:assert/strict";
import test from "node:test";
import { money } from "../src/index.js";

test("money formats cents", () => {
  assert.equal(money(1250), "$12.50");
});
