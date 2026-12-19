import assert from "node:assert/strict";
import { test } from "node:test";

import { regionFirst } from "../src/records.ts";

const rows = [
  { id: "a", region: "genome-basin" },
  { id: "b", region: "photon-mountain" },
  { id: "c", region: "elsewhere" },
  { id: "d", region: "genome-basin" },
];

test("a region's own records come first, and the rest of Colorado follows in its order", () => {
  const { own, statewide } = regionFirst(rows, "genome-basin");
  assert.deepEqual(own.map((r) => r.id), ["a", "d"]);
  assert.deepEqual(statewide.map((r) => r.id), ["b", "c"]);
});

test("a region with no record of its own still has the statewide group, so no tab is empty", () => {
  const { own, statewide } = regionFirst(rows, "therma-caldera");
  assert.deepEqual(own, []);
  assert.equal(statewide.length, 4);
});

test("the main site, with no region, takes every record as its own", () => {
  const { own, statewide } = regionFirst(rows, null);
  assert.equal(own.length, 4);
  assert.deepEqual(statewide, []);
});
