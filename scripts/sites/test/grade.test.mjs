import assert from "node:assert/strict";
import { test } from "node:test";

import { answers, compare, gradeSite, tally } from "../lib/grade.mjs";

const contract = {
  surfaces: [
    { id: "startups", label: "Startups", kind: "tab", paths: ["/startups/"] },
    { id: "resources", label: "Resources", kind: "tab", paths: ["/resources/"] },
    { id: "map", label: "Map", kind: "map", paths: ["/map/"] },
    { id: "community", label: "Community", kind: "community", paths: ["/community/"] },
    { id: "search", label: "Search", kind: "search", paths: ["/search/"] },
    { id: "connect", label: "Connect your AI", kind: "connect", paths: ["/ai/", "/connect/"] },
  ],
  endpoint: "/mcp",
};

const ok = { status: 200 };
const gone = { status: 404 };
const emptyHome = { nav: [], slack: false, linkedinGroup: false, siteSearch: false };

function obs(over = {}) {
  return { paths: {}, home: emptyHome, pages: {}, ...over };
}

test("answers: 2xx, or a same-site redirect that lands on 2xx", () => {
  const o = obs({
    paths: {
      "/a/": ok,
      "/b/": { status: 301, location: "/a/", final: 200 },
      "/c/": { status: 302, location: "https://forms.example/x", final: 200, external: true },
      "/d/": { status: 301, location: "/gone/", final: 404 },
      "/e/": gone,
      "/f/": { status: 302, location: "/", final: 200, landed: "/" },
      "/g/": { status: 301, location: "/g/", loop: true },
    },
  });
  assert.equal(answers(o, "/a/"), true);
  assert.equal(answers(o, "/b/"), true);
  assert.equal(answers(o, "/c/"), false);
  assert.equal(answers(o, "/d/"), false);
  assert.equal(answers(o, "/e/"), false);
  assert.equal(answers(o, "/f/"), false, "a redirect to the home page is a soft 404");
  assert.equal(answers(o, "/g/"), false, "a redirect loop");
  assert.equal(answers(o, "/never-fetched/"), false);
});

test("a tab is present when its path answers and the main nav carries its label", () => {
  const o = obs({
    paths: { "/startups/": ok, "/resources/": ok },
    home: { ...emptyHome, nav: [{ label: "startups", href: "/leaderboard/" }, { label: "Resources", href: "/resources/" }] },
  });
  const r = gradeSite(contract, { standIns: {} }, o);
  assert.equal(r.startups.grade, "present");
  assert.equal(r.startups.conforms, false, "the label points somewhere else");
  assert.equal(r.resources.grade, "present");
  assert.equal(r.resources.conforms, true);
});

test("a tab is partial when it answers outside the nav, or only a stand-in answers", () => {
  const o = obs({ paths: { "/startups/": ok, "/resources/": gone, "/directory/": ok } });
  const r = gradeSite(contract, { standIns: { resources: "/directory/" } }, o);
  assert.equal(r.startups.grade, "partial");
  assert.equal(r.resources.grade, "partial");
  assert.equal(r.resources.conforms, false);
});

test("a tab is missing when nothing answers", () => {
  const r = gradeSite(contract, { standIns: { resources: "/directory/" } }, obs({ paths: { "/directory/": gone } }));
  assert.equal(r.startups.grade, "missing");
  assert.equal(r.resources.grade, "missing");
});

test("map: live is present, static or a stand-in is partial", () => {
  const live = gradeSite(contract, { standIns: {} }, obs({ paths: { "/map/": ok }, pages: { "/map/": { liveMap: true } } }));
  const still = gradeSite(contract, { standIns: {} }, obs({ paths: { "/map/": ok }, pages: { "/map/": { liveMap: false } } }));
  const stand = gradeSite(contract, { standIns: { map: "/regions/" } }, obs({ paths: { "/regions/": ok } }));
  const none = gradeSite(contract, { standIns: {} }, obs());
  assert.deepEqual([live.map.grade, still.map.grade, stand.map.grade, none.map.grade], ["present", "partial", "partial", "missing"]);
});

test("community: the page plus both links is present, any one of the three is partial", () => {
  const full = obs({ paths: { "/community/": ok }, home: { ...emptyHome, slack: true, linkedinGroup: true } });
  const linksOnly = obs({ home: { ...emptyHome, slack: true, linkedinGroup: true } });
  const pageOnly = obs({ paths: { "/community/": ok } });
  const g = (o) => gradeSite(contract, { standIns: {} }, o).community.grade;
  assert.deepEqual([g(full), g(linksOnly), g(pageOnly), g(obs())], ["present", "partial", "partial", "missing"]);
});

test("search: a site search is present, a filter on the stand-in page is partial", () => {
  const site = obs({ home: { ...emptyHome, siteSearch: true } });
  const page = obs({ paths: { "/search/": ok } });
  const filter = obs({ paths: { "/directory/": ok }, pages: { "/directory/": { filter: true } } });
  const plain = obs({ paths: { "/directory/": ok }, pages: { "/directory/": { filter: false } } });
  const g = (o) => gradeSite(contract, { standIns: { search: "/directory/" } }, o).search.grade;
  assert.deepEqual([g(site), g(page), g(filter), g(plain)], ["present", "present", "partial", "missing"]);
});

test("connect: a page plus the endpoint is present, one of them is partial", () => {
  const both = obs({ paths: { "/ai/": ok, "/mcp": { status: 405 } } });
  const pageOnly = obs({ paths: { "/connect/": ok, "/mcp": gone } });
  const endpointOnly = obs({ paths: { "/mcp": ok } });
  const g = (o) => gradeSite(contract, { standIns: {} }, o).connect.grade;
  assert.deepEqual([g(both), g(pageOnly), g(endpointOnly), g(obs())], ["present", "partial", "partial", "missing"]);
});

test("conforms needs every contract path, the label on a contract path and a present grade", () => {
  const nav = [{ label: "Connect your AI", href: "/ai/" }];
  const onePath = obs({ paths: { "/ai/": ok, "/mcp": { status: 405 } }, home: { ...emptyHome, nav } });
  const twoPaths = obs({ paths: { "/ai/": ok, "/connect/": { status: 301, location: "/ai/", final: 200 }, "/mcp": { status: 405 } }, home: { ...emptyHome, nav } });
  assert.equal(gradeSite(contract, { standIns: {} }, onePath).connect.conforms, false);
  assert.equal(gradeSite(contract, { standIns: {} }, twoPaths).connect.conforms, true);
});

test("tally counts grades and conforming cells across sites", () => {
  const grid = {
    a: { x: { grade: "present", conforms: true }, y: { grade: "partial", conforms: false } },
    b: { x: { grade: "missing", conforms: false }, y: { grade: "present", conforms: false } },
  };
  assert.deepEqual(tally(grid), { present: 2, partial: 1, missing: 1, conforming: 1, cells: 4 });
});

test("compare lists cells below and above the baseline", () => {
  const site = { baseline: { grades: { x: "partial", y: "present", z: "missing" } } };
  const result = { x: { grade: "missing" }, y: { grade: "present" }, z: { grade: "partial" } };
  assert.deepEqual(compare(site, result), {
    below: [{ surface: "x", baseline: "partial", now: "missing" }],
    above: [{ surface: "z", baseline: "missing", now: "partial" }],
  });
});
