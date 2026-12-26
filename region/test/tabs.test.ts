import assert from "node:assert/strict";
import { test } from "node:test";

import { safeHref, TABS, tabRows, type Data } from "../src/tabs.ts";
import { splitOwnByPlacement } from "../src/site.ts";

const data: Data = {
  startups: [{ id: "acme", name: "Acme", website: "https://acme.example", hq_city: "Aurora", sector: "Biotech", description: "Makes things.", region: "genome-basin" }],
  investors: [{ id: "fund", name: "Fund", website: "https://fund.example/", hq_city: "Denver", investor_type: "vc", stages: ["seed", "series-a"], description: "Invests.", region: "photon-mountain" }],
  "angel-investors": [{ id: "angel", name: "Alex Angel", website: "https://angel.example/", hq_city: "Boulder", role_headline: "Operator angel", stages: ["pre-seed"], description: "Backs Colorado founders.", region: "photon-mountain" }],
  sponsors: [{ id: "edc", name: "EDC", website: "https://edc.example/", hq_city: "Aurora", sponsor_type: "economic-development", description: "Backs founders.", region: "genome-basin" }],
  mentors: [{ id: "sbdc", name: "Denver SBDC", website: "https://sbdc.example/", hq_city: "Denver", mentor_type: "sbdc-office", description: "Advises founders.", region: "photon-mountain" }],
  resources: [{ id: "lab", name: "Lab", url: "https://lab.example/", stage: "support", city: "Aurora", type: "nonprofit", description: "Bench space.", region: "genome-basin" }],
  events: [
    { id: "e1", title: "Demo night", start: "2026-12-15T18:30:00-07:00", end: "2026-12-15T20:00:00-07:00", allDay: false, location: "Taft, 675 15th Street, Denver, Colorado", url: "https://ev.example/1", inPerson: true, region: "photon-mountain" },
    { id: "e2", title: "Online office hours", start: "2026-12-16", end: "2026-12-16", allDay: true, location: null, url: null, inPerson: false, region: "elsewhere" },
  ],
};

test("the seven tabs are the contract's seven, in its order, each linking to its main-site page and form", () => {
  assert.deepEqual(TABS.map((t) => t.id), ["startups", "investors", "angel-investors", "sponsors", "mentors", "resources", "events"]);
  for (const tab of TABS) {
    assert.match(tab.nominate.href, /^https:\/\/coloradostartups\.org\//);
    assert.match(tab.more.href, /^https:\/\/coloradostartups\.org\//);
  }
  const by = Object.fromEntries(TABS.map((t) => [t.id, t]));
  // /sponsors/ on the main site is GitHub Sponsors, not the community sponsor directory.
  assert.equal(by.sponsors.more.href, "https://coloradostartups.org/sponsor-leaderboard/");
  assert.equal(by.resources.more.href, "https://coloradostartups.org/ecosystem-canvas/");
  assert.equal(by.resources.nominate.href, "https://coloradostartups.org/ecosystem-canvas/suggest/");
  assert.equal(by.events.more.href, "https://coloradostartups.org/event-calendar/");
  assert.equal(by.events.nominate.href, "https://coloradostartups.org/event-calendar/submit/");
});

test("each dataset becomes rows with a title, a link, a line of facts and its region", () => {
  assert.deepEqual(tabRows("startups", data), [
    { id: "acme", title: "Acme", href: "https://acme.example/", facts: ["Biotech", "Aurora"], text: "Makes things.", region: "genome-basin" },
  ]);
  assert.deepEqual(tabRows("investors", data)[0].facts, ["Venture capital", "Seed, Series A", "Denver"]);
  assert.deepEqual(tabRows("angel-investors", data)[0].facts, ["Operator angel", "Pre-seed", "Boulder"]);
  assert.deepEqual(tabRows("sponsors", data)[0].facts, ["Economic development", "Aurora"]);
  assert.deepEqual(tabRows("mentors", data)[0].facts, ["SBDC Office", "Denver"]);
  assert.deepEqual(tabRows("resources", data)[0].facts, ["Nonprofit", "Aurora"]);
});

test("an event row shows its day in Colorado time, its time unless all day, and where", () => {
  const [night, hours] = tabRows("events", data);
  assert.deepEqual(night.facts, ["Tue, Dec 15, 2026", "6:30 PM", "Taft, 675 15th Street, Denver, Colorado"]);
  assert.deepEqual(hours.facts, ["Wed, Dec 16, 2026", "Online"]);
  assert.equal(hours.href, null);
});

// Links come from pulled JSON, so only http(s) may become an href.
test("safeHref keeps http(s) links and drops script, data and broken ones", () => {
  assert.equal(safeHref("https://acme.example/a"), "https://acme.example/a");
  assert.equal(safeHref("http://acme.example"), "http://acme.example/");
  for (const bad of ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,x", "not a url", "", null, undefined]) {
    assert.equal(safeHref(bad), null, String(bad));
  }
  const evil: Data = { ...data, startups: [{ ...data.startups[0], website: "javascript:alert(1)" }] };
  assert.equal(tabRows("startups", evil)[0].href, null);
});

test("tabRows preserves placement metadata when present and splitOwnByPlacement separates inside vs surrounding", () => {
  const geoData: Data = {
    startups: [
      { ...data.startups[0], id: "in-co", region: "genome-basin", placement: "inside", address: "12635 E Montview Blvd, Aurora, CO" },
      { ...data.startups[0], id: "sur-co", region: "genome-basin", placement: "surrounding", distance_km: 4.2, address: "24000 E Colfax Ave, Aurora, CO" },
    ],
    investors: [],
    "angel-investors": [],
    sponsors: [],
    mentors: [],
    resources: [],
    events: [],
  };
  const rows = tabRows("startups", geoData);
  const split = splitOwnByPlacement(rows);
  assert.equal(split.inside.length, 1);
  assert.equal(split.surrounding.length, 1);
  assert.equal(split.surrounding[0]!.distanceKm, 4.2);
});
