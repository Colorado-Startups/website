import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { isCurrent, mainNav } from "../src/nav.ts";

const contract = JSON.parse(readFileSync(new URL("../../../sites/contract.json", import.meta.url), "utf8"));

test("the main nav is the contract: eleven links, its labels, its first paths, its order", () => {
  const nav = mainNav(contract.surfaces);
  assert.equal(nav.length, 11);
  assert.deepEqual(
    nav.map((link) => link.label),
    contract.surfaces.map((s: { label: string }) => s.label),
  );
  for (const [i, link] of nav.entries()) assert.equal(link.href, contract.surfaces[i].paths[0]);
  assert.deepEqual(nav[10], { id: "connect", label: "Connect your AI", href: "/ai/" });
});

test("a site's own links come after the contract's eleven", () => {
  const about = { id: "about", label: "About", href: "/about/" };
  const nav = mainNav(contract.surfaces, [about]);
  assert.equal(nav.length, 12);
  assert.deepEqual(nav.at(-1), about);
});

test("a site's own link may not reuse a contract label or path", () => {
  assert.throws(() => mainNav(contract.surfaces, [{ id: "x", label: "Events", href: "/x/" }]), /Events/);
  assert.throws(() => mainNav(contract.surfaces, [{ id: "x", label: "X", href: "/map/" }]), /\/map\//);
});

test("isCurrent marks the link whose section holds the page", () => {
  const nav = mainNav(contract.surfaces);
  const current = (path: string) => nav.filter((link) => isCurrent(link, path)).map((link) => link.id);
  assert.deepEqual(current("/startups/"), ["startups"]);
  assert.deepEqual(current("/startups/acme/"), ["startups"]);
  assert.deepEqual(current("/"), []);
  assert.deepEqual(current("/ai/"), ["connect"]);
});
