import assert from "node:assert/strict";
import { test } from "node:test";

import { TABS, tabRows, type Data } from "../src/tabs.ts";

const data: Data = {
  startups: [{ id: "acme", name: "Acme", website: "https://acme.example", hq_city: "Aurora", sector: "Biotech", description: "Makes things.", region: "genome-basin" }],
  investors: [{ id: "fund", name: "Fund", website: "https://fund.example/", hq_city: "Denver", investor_type: "vc", stages: ["seed", "series-a"], description: "Invests.", region: "photon-mountain" }],
  sponsors: [{ id: "edc", name: "EDC", website: "https://edc.example/", hq_city: "Aurora", sponsor_type: "economic-development", description: "Backs founders.", region: "genome-basin" }],
  resources: [{ id: "lab", name: "Lab", url: "https://lab.example/", stage: "support", city: "Aurora", type: "nonprofit", description: "Bench space.", region: "genome-basin" }],
  events: [
    { id: "e1", title: "Demo night", start: "2026-12-15T18:30:00-07:00", end: "2026-12-15T20:00:00-07:00", allDay: false, location: "Taft, 675 15th Street, Denver, Colorado", url: "https://ev.example/1", inPerson: true, region: "photon-mountain" },
    { id: "e2", title: "Online office hours", start: "2026-12-16", end: "2026-12-16", allDay: true, location: null, url: null, inPerson: false, region: "elsewhere" },
  ],
};

test("the five tabs are the contract's five, in its order, each with a nominate link on the main site", () => {
  assert.deepEqual(TABS.map((t) => t.id), ["startups", "investors", "sponsors", "resources", "events"]);
  for (const tab of TABS) {
    assert.match(tab.nominate.href, /^https:\/\/coloradostartups\.org\//);
    assert.equal(tab.more.href, `https://coloradostartups.org/${tab.id}/`);
  }
});

test("each dataset becomes rows with a title, a link, a line of facts and its region", () => {
  assert.deepEqual(tabRows("startups", data), [
    { id: "acme", title: "Acme", href: "https://acme.example", facts: ["Biotech", "Aurora"], text: "Makes things.", region: "genome-basin" },
  ]);
  assert.deepEqual(tabRows("investors", data)[0].facts, ["Venture capital", "Seed, Series A", "Denver"]);
  assert.deepEqual(tabRows("sponsors", data)[0].facts, ["Economic development", "Aurora"]);
  assert.deepEqual(tabRows("resources", data)[0].facts, ["Nonprofit", "Aurora"]);
});

test("an event row shows its day in Colorado time, its time unless all day, and where", () => {
  const [night, hours] = tabRows("events", data);
  assert.deepEqual(night.facts, ["Tue, Dec 15, 2026", "6:30 PM", "Taft, 675 15th Street, Denver, Colorado"]);
  assert.deepEqual(hours.facts, ["Wed, Dec 16, 2026", "Online"]);
  assert.equal(hours.href, null);
});
