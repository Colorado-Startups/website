import assert from "node:assert/strict";
import { test } from "node:test";

import { renderGrid } from "../lib/report.mjs";

test("renderGrid draws one row per surface, one column per site and the totals", () => {
  const contract = { surfaces: [{ id: "startups", label: "Startups" }, { id: "map", label: "Map" }] };
  const sites = [{ id: "main", name: "Colorado Startups" }, { id: "gb", name: "Genome Basin" }];
  const grid = {
    main: { startups: { grade: "present", conforms: true }, map: { grade: "partial", conforms: false } },
    gb: { startups: { grade: "missing", conforms: false }, map: { grade: "present", conforms: false } },
  };
  const out = renderGrid(contract, sites, grid);
  assert.match(out, /\| Surface \| Colorado Startups \| Genome Basin \|/);
  assert.match(out, /\| Startups \| ● ✓ \| ○ \|/);
  assert.match(out, /\| Map \| ◐ \| ● \|/);
  assert.match(out, /2 present, 1 partial, 1 missing of 4/);
  assert.match(out, /1 of 4 at the contract path and label/);
});

test("renderGrid marks a site that could not be read with ? and leaves it out of the totals", () => {
  const contract = { surfaces: [{ id: "startups", label: "Startups" }] };
  const sites = [{ id: "main", name: "Colorado Startups" }, { id: "gb", name: "Genome Basin" }];
  const out = renderGrid(contract, sites, { main: { startups: { grade: "present", conforms: false } } });
  assert.match(out, /\| Startups \| ● \| \? \|/);
  assert.match(out, /1 present, 0 partial, 0 missing of 1/);
  assert.match(out, /\? could not be read/);
});
