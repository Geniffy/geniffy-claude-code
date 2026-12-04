import assert from "node:assert/strict";
import test from "node:test";
import { line } from "../src/cart.js";

test("a cart line shows quantity, name and price", () => {
  assert.equal(line({ qty: 2, name: "Tea", cents: 350 }), "2 x Tea: $7.00");
});
