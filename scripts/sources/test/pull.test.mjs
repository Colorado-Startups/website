import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { FILES, pull, tagResources } from "../pull.mjs";

const regions = [
  { id: "genome-basin", resources: ["r1"] },
  { id: "photon-mountain", resources: ["r2"] },
];
const data = {
  companies: [{ id: "c1", region: "genome-basin" }],
  investors: [],
  "sponsor-leaderboard": [{ id: "s1", region: "elsewhere" }],
  "mentor-leaderboard": [{ id: "m1", region: "photon-mountain" }],
  resources: [{ id: "r1" }, { id: "r2" }, { id: "r3" }],
  events: [{ id: "e1", region: "photon-mountain" }],
  regions,
};
const serve = (files) => async (url) => {
  const name = new URL(url).pathname.replace(/^\/data\/|\.json$/g, "");
  if (!(name in files)) return new Response("not found", { status: 404 });
  return new Response(typeof files[name] === "string" ? files[name] : JSON.stringify(files[name]), { status: 200 });
};
// Every fixture folder is removed after the suite: CI's tmp-leak-check fails on any left in TMPDIR.
const made = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
const dir = () => {
  const d = mkdtempSync(join(tmpdir(), "sources-"));
  made.push(d);
  return d;
};

test("tagResources gives each resource the region that lists it, or elsewhere", () => {
  assert.deepEqual(tagResources(data.resources, regions), [
    { id: "r1", region: "genome-basin" },
    { id: "r2", region: "photon-mountain" },
    { id: "r3", region: "elsewhere" },
  ]);
  const geoRegions = [
    { id: "photon-mountain", cities: ["Boulder"], nearby: ["Longmont"], resources: ["r1", "r2"] },
  ];
  assert.deepEqual(
    tagResources(
      [
        { id: "r1", city: "Boulder" },
        { id: "r2", city: "Longmont" },
      ],
      geoRegions,
    ),
    [
      { id: "r1", city: "Boulder", region: "photon-mountain", placement: "inside" },
      { id: "r2", city: "Longmont", region: "photon-mountain", placement: "surrounding" },
    ],
  );
});

test("pull writes the six files, with a region on every resource", async () => {
  const out = dir();
  const counts = await pull({ fetchImpl: serve(data), out });
  assert.deepEqual(readdirSync(out).sort(), FILES.map((f) => `${f}.json`).sort());
  assert.deepEqual(counts, { companies: 1, investors: 0, "sponsor-leaderboard": 1, "mentor-leaderboard": 1, resources: 3, events: 1, regions: 2 });
  assert.equal(JSON.parse(readFileSync(join(out, "resources.json"), "utf8"))[2].region, "elsewhere");
});

test("pull asks only the source for the six files, with GET", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, method: init?.method ?? "GET" });
    return serve(data)(url);
  };
  await pull({ fetchImpl, out: dir(), source: "https://main.example/data/" });
  assert.deepEqual(calls.map((c) => c.url).sort(), FILES.map((f) => `https://main.example/data/${f}.json`).sort());
  assert.ok(calls.every((c) => c.method === "GET"));
});

test("a missing file, a file that is not a list, or bad JSON fails and writes nothing", async () => {
  for (const broken of [{ ...data, events: undefined }, { ...data, companies: { rows: [] } }, { ...data, regions: "{ not json" }]) {
    const files = Object.fromEntries(Object.entries(broken).filter(([, v]) => v !== undefined));
    const out = dir();
    await assert.rejects(pull({ fetchImpl: serve(files), out }), /could not pull/);
    assert.deepEqual(readdirSync(out), []);
  }
});

test("pull falls back to [] on 404 for mentor-leaderboard until main deploy ships it", async () => {
  const withoutMentors = Object.fromEntries(Object.entries(data).filter(([k]) => k !== "mentor-leaderboard"));
  const out = dir();
  const counts = await pull({ fetchImpl: serve(withoutMentors), out });
  assert.equal(counts["mentor-leaderboard"], 0);
  assert.deepEqual(JSON.parse(readFileSync(join(out, "mentor-leaderboard.json"), "utf8")), []);
});
