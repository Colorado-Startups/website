import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { parseArgs, run } from "../check.mjs";
import { SITES_DIR } from "../lib/load.mjs";
import { CouldNotCheck } from "../lib/observe.mjs";

const RECORDED = join(SITES_DIR, "baseline/observations.json");
const quiet = () => {
  const out = [];
  return { out, io: { log: (s) => out.push(s), warn: (s) => out.push(s) } };
};

test("parseArgs takes exactly one of --live and --from, and --record only with --live", () => {
  assert.deepEqual(parseArgs(["--live"]), { live: true, from: null, record: null });
  assert.deepEqual(parseArgs(["--from", "x.json"]), { live: false, from: "x.json", record: null });
  assert.equal(parseArgs([]), null);
  assert.equal(parseArgs(["--live", "--from", "x.json"]), null);
  assert.equal(parseArgs(["--from", "x.json", "--record", "y.json"]), null);
  assert.equal(parseArgs(["--nope"]), null);
});

test("exit 2 on a usage error", async () => {
  const { io } = quiet();
  assert.equal(await run(["--nope"], io), 2);
});

test("exit 0 and a whole grid on the recorded observations", async () => {
  const { out, io } = quiet();
  assert.equal(await run(["--from", RECORDED], io), 0);
  assert.match(out.join("\n"), /\d+ present, \d+ partial, \d+ missing of 63/);
});

test("exit 1 and a FELL line when a cell drops below its baseline", async () => {
  const data = JSON.parse(readFileSync(RECORDED, "utf8"));
  data.sites.main.paths["/community/"] = { status: 404 };
  const file = join(mkdtempSync(join(tmpdir(), "site-contract-")), "fell.json");
  writeFileSync(file, JSON.stringify(data));
  const { out, io } = quiet();
  assert.equal(await run(["--from", file], io), 1);
  assert.match(out.join("\n"), /FELL: main community was present, is partial/);
});

test("exit 0 and a ROSE line when a cell beats its baseline", async () => {
  const data = JSON.parse(readFileSync(RECORDED, "utf8"));
  data.sites["genome-basin"].paths["/startups/"] = { status: 200 };
  const file = join(mkdtempSync(join(tmpdir(), "site-contract-")), "rose.json");
  writeFileSync(file, JSON.stringify(data));
  const { out, io } = quiet();
  assert.equal(await run(["--from", file], io), 0);
  assert.match(out.join("\n"), /ROSE: genome-basin startups was missing, is partial/);
});

test("exit 3 when a site cannot be read or a file is missing", async () => {
  const { io } = quiet();
  const down = async () => {
    throw new CouldNotCheck("https://x.example/: fetch failed");
  };
  assert.equal(await run(["--live"], { ...io, observe: down }), 3, "every site down");
  assert.equal(await run(["--from", "/nonexistent/observations.json"], io), 3);
});

// Exit 3 passes in CI (04_tools/ci_gate.sh), so only "the site did not answer" may
// use it. A bug in the check or an unsound sites/ folder must turn the run red.
test("a programming error while observing is thrown, never reported as could not check", async () => {
  const { io } = quiet();
  const buggy = async () => {
    throw new TypeError("x is not a function");
  };
  await assert.rejects(run(["--live"], { ...io, observe: buggy }), TypeError);
});

test("exit 1 when sites/ is not sound", async () => {
  const { out, io } = quiet();
  const unsound = () => {
    throw new Error("sites/ is not sound:\n  sites/main/site.json baseline has no grade for \"map\"");
  };
  assert.equal(await run(["--live"], { ...io, loadSites: unsound }), 1);
  assert.match(out.join("\n"), /not sound/);
});

test("exit 2 when the --from file is not an observation file", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "site-contract-")), "bad.json");
  const { io } = quiet();
  // Valid JSON with no sites object is not "every site unread": CI would pass that as exit 3.
  for (const text of ["{ not json", "{}", '{"sites":[]}', "null"]) {
    writeFileSync(file, text);
    assert.equal(await run(["--from", file], io), 2, text);
  }
});

// One site that does not answer must not void the other six.
test("one unreadable site: the rest are graded, and the exit is 3 when nothing fell", async () => {
  const data = JSON.parse(readFileSync(RECORDED, "utf8"));
  const observe = async (contract, site) => {
    if (site.id === "genome-basin") throw new CouldNotCheck("https://genomebasin.co/: fetch failed");
    return data.sites[site.id];
  };
  const { out, io } = quiet();
  assert.equal(await run(["--live"], { ...io, observe }), 3);
  const text = out.join("\n");
  assert.match(text, /could not check genome-basin/);
  assert.match(text, /\| Startups \| ● \| ○ \| ○ \| ○ \| \? \| ○ \| ○ \|/);
});

test("one unreadable site and a fallen cell elsewhere: exit 1 wins", async () => {
  const data = JSON.parse(readFileSync(RECORDED, "utf8"));
  data.sites.main.paths["/community/"] = { status: 404 };
  const observe = async (contract, site) => {
    if (site.id === "genome-basin") throw new CouldNotCheck("https://genomebasin.co/: fetch failed");
    return data.sites[site.id];
  };
  const { out, io } = quiet();
  assert.equal(await run(["--live"], { ...io, observe }), 1);
  assert.match(out.join("\n"), /FELL: main community/);
});

// A recording is the evidence for a baseline. One with a site missing would look whole.
test("--record writes nothing while a site is unread", async () => {
  const data = JSON.parse(readFileSync(RECORDED, "utf8"));
  const observe = async (contract, site) => {
    if (site.id === "genome-basin") throw new CouldNotCheck("https://genomebasin.co/: fetch failed");
    return data.sites[site.id];
  };
  const file = join(mkdtempSync(join(tmpdir(), "site-contract-")), "partial.json");
  const { out, io } = quiet();
  assert.equal(await run(["--live", "--record", file], { ...io, observe }), 3);
  assert.equal(existsSync(file), false);
  assert.match(out.join("\n"), /not recorded/);
});

test("--record writes every site when all were read", async () => {
  const data = JSON.parse(readFileSync(RECORDED, "utf8"));
  const file = join(mkdtempSync(join(tmpdir(), "site-contract-")), "whole.json");
  const { io } = quiet();
  assert.equal(await run(["--live", "--record", file], { ...io, observe: async (c, site) => data.sites[site.id] }), 0);
  assert.equal(Object.keys(JSON.parse(readFileSync(file, "utf8")).sites).length, 7);
});
