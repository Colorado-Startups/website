import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { parseArgs, run } from "../check.mjs";
import { load, SITES_DIR } from "../lib/load.mjs";
import { CouldNotCheck } from "../lib/observe.mjs";

const RECORDED = join(SITES_DIR, "baseline/observations.json");
const quiet = () => {
  const out = [];
  return { out, io: { log: (s) => out.push(s), warn: (s) => out.push(s) } };
};

function tempFile(t, name, contents) {
  const dir = mkdtempSync(join(tmpdir(), "site-contract-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, name);
  if (contents !== undefined) writeFileSync(file, contents);
  return file;
}

test("parseArgs takes exactly one of --live and --from, and --record only with --live", () => {
  assert.deepEqual(parseArgs(["--live"]), { live: true, from: null, record: null, sites: [], origin: null, target: false, drift: false });
  assert.deepEqual(parseArgs(["--from", "x.json"]), { live: false, from: "x.json", record: null, sites: [], origin: null, target: false, drift: false });
  assert.deepEqual(parseArgs(["--live", "--target", "--drift"]), {
    live: true,
    from: null,
    record: null,
    sites: [],
    origin: null,
    target: true,
    drift: true,
  });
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
  assert.match(out.join("\n"), /\d+ present, \d+ partial, \d+ missing of 88/);
});

test("exit 1 and a FELL line when a cell drops below its baseline", async (t) => {
  const data = JSON.parse(readFileSync(RECORDED, "utf8"));
  data.sites.main.paths["/community/"] = { status: 404 };
  const file = tempFile(t, "fell.json", JSON.stringify(data));
  const { out, io } = quiet();
  assert.equal(await run(["--from", file], io), 1);
  assert.match(out.join("\n"), /FELL: main community was present, is partial/);
});

test("exit 0 and a ROSE line when a cell beats its baseline", async (t) => {
  const loaded = load();
  const sites = loaded.sites.map((s) =>
    s.id === "graviton-upland" ? { ...s, baseline: { ...s.baseline, grades: { ...s.baseline.grades, startups: "missing" } } } : s,
  );
  const data = JSON.parse(readFileSync(RECORDED, "utf8"));
  data.sites["graviton-upland"].home.nav = data.sites["graviton-upland"].home.nav.filter((n) => n.label !== "Startups");
  const file = tempFile(t, "rose.json", JSON.stringify(data));
  const { out, io } = quiet();
  assert.equal(await run(["--from", file], { ...io, loadSites: () => ({ contract: loaded.contract, sites }) }), 0);
  assert.match(out.join("\n"), /ROSE: graviton-upland startups was missing, is partial/);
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

test("exit 2 when the --from file is not an observation file", async (t) => {
  const file = tempFile(t, "bad.json");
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
    if (site.id === "neuron-basin") throw new CouldNotCheck("https://neuron-basin.coloradostartups.org/: fetch failed");
    return data.sites[site.id];
  };
  const { out, io } = quiet();
  assert.equal(await run(["--live"], { ...io, observe }), 3);
  const text = out.join("\n");
  assert.match(text, /could not check neuron-basin/);
  assert.match(text, /\| Startups \| ● ✓ \| ● ✓ \| ● ✓ \| ● ✓ \| \? \| ● ✓ \| ● ✓ \|/);
});

test("one unreadable site and a fallen cell elsewhere: exit 1 wins", async () => {
  const data = JSON.parse(readFileSync(RECORDED, "utf8"));
  data.sites.main.paths["/community/"] = { status: 404 };
  const observe = async (contract, site) => {
    if (site.id === "neuron-basin") throw new CouldNotCheck("https://neuron-basin.coloradostartups.org/: fetch failed");
    return data.sites[site.id];
  };
  const { out, io } = quiet();
  assert.equal(await run(["--live"], { ...io, observe }), 1);
  assert.match(out.join("\n"), /FELL: main community/);
});

// A recording is the evidence for a baseline. One with a site missing would look whole.
test("--record writes nothing while a site is unread", async (t) => {
  const data = JSON.parse(readFileSync(RECORDED, "utf8"));
  const observe = async (contract, site) => {
    if (site.id === "neuron-basin") throw new CouldNotCheck("https://neuron-basin.coloradostartups.org/: fetch failed");
    return data.sites[site.id];
  };
  const file = tempFile(t, "partial.json");
  const { out, io } = quiet();
  assert.equal(await run(["--live", "--record", file], { ...io, observe }), 3);
  assert.equal(existsSync(file), false);
  assert.match(out.join("\n"), /not recorded/);
});

test("--record writes every site when all were read", async (t) => {
  const data = JSON.parse(readFileSync(RECORDED, "utf8"));
  const file = tempFile(t, "whole.json");
  const { io } = quiet();
  assert.equal(await run(["--live", "--record", file], { ...io, observe: async (c, site) => data.sites[site.id] }), 0);
  assert.equal(Object.keys(JSON.parse(readFileSync(file, "utf8")).sites).length, 8);
});

// Phase 1 grades one site's new build before it goes live: one site, another origin, the full target.
test("parseArgs: --site repeats, --origin needs --live and one --site, --record takes every site", () => {
  assert.deepEqual(parseArgs(["--live", "--site", "main", "--site", "neuron-basin"]).sites, ["main", "neuron-basin"]);
  assert.equal(parseArgs(["--live", "--site", "main", "--origin", "http://localhost:8787"]).origin, "http://localhost:8787");
  assert.equal(parseArgs(["--live", "--origin", "http://localhost:8787"]), null, "no site named");
  assert.equal(parseArgs(["--live", "--site", "a", "--site", "b", "--origin", "http://localhost:8787"]), null, "two sites");
  assert.equal(parseArgs(["--from", "x.json", "--site", "a", "--origin", "http://localhost:8787"]), null, "not live");
  assert.equal(parseArgs(["--live", "--site", "a", "--origin", "localhost:8787"]), null, "not a URL");
  assert.equal(parseArgs(["--live", "--site", "a", "--record", "y.json"]), null, "a recording holds every site");
  assert.equal(parseArgs(["--from", "x.json", "--target"]).target, true);
});

test("--site grades only the sites named", async () => {
  const { out, io } = quiet();
  assert.equal(await run(["--from", RECORDED, "--site", "neuron-basin"], io), 0);
  const text = out.join("\n");
  assert.match(text, /\| Surface \| Neuron Basin \|\n/);
  assert.match(text, /of 11\./);
});

test("exit 2 when --site names no site", async () => {
  const { out, io } = quiet();
  assert.equal(await run(["--from", RECORDED, "--site", "nope"], io), 2);
  assert.match(out.join("\n"), /no site "nope"/);
});

test("--origin reads the one site from that origin", async () => {
  const data = JSON.parse(readFileSync(RECORDED, "utf8"));
  const calls = [];
  const observe = async (contract, site, options) => {
    calls.push([site.id, options]);
    return data.sites[site.id];
  };
  const { io } = quiet();
  assert.equal(await run(["--live", "--site", "neuron-basin", "--origin", "http://localhost:8787"], { ...io, observe }), 0);
  assert.deepEqual(calls, [["neuron-basin", { origin: "http://localhost:8787" }]]);
});

test("--target: exit 1 and a SHORT line for each cell not at the contract path and label", async (t) => {
  const data = JSON.parse(readFileSync(RECORDED, "utf8"));
  data.sites["graviton-upland"].paths["/startups/"] = { status: 404 };
  data.sites["graviton-upland"].home.nav = data.sites["graviton-upland"].home.nav.filter((n) => n.label !== "Connect your AI");
  const file = tempFile(t, "short.json", JSON.stringify(data));
  const { out, io } = quiet();
  assert.equal(await run(["--from", file, "--site", "graviton-upland", "--target"], io), 1);
  const text = out.join("\n");
  assert.match(text, /SHORT: graviton-upland startups is missing/);
  assert.match(text, /SHORT: graviton-upland connect is present, but not at the contract path and label/);
  assert.doesNotMatch(text, /ROSE/);
});

test("--target: exit 0 when every cell conforms", async (t) => {
  const { contract } = (await import("../lib/load.mjs")).load();
  const paths = Object.fromEntries(contract.surfaces.flatMap((s) => s.paths).map((p) => [p, { status: 200 }]));
  paths[contract.endpoint] = { status: 405 };
  const whole = {
    paths,
    home: {
      nav: contract.surfaces.map((s) => ({ label: s.label, href: s.paths[0] })),
      slack: true,
      linkedinGroup: true,
      siteSearch: true,
    },
    pages: { "/map/": { liveMap: true, filter: false } },
  };
  const file = tempFile(t, "whole-site.json", JSON.stringify({ sites: { "neuron-basin": whole } }));
  const { out, io } = quiet();
  assert.equal(await run(["--from", file, "--site", "neuron-basin", "--target"], io), 0, out.join("\n"));
  assert.match(out.join("\n"), /11 of 11 at the contract path and label/);
});

// An origin is compared with each redirect's own origin, so it is held in the form a URL reports.
test("parseArgs: --origin is normalised, and takes no path, query, fragment or sign-in", () => {
  const origin = (value) => parseArgs(["--live", "--site", "a", "--origin", value])?.origin ?? null;
  assert.equal(origin("http://localhost:80"), "http://localhost");
  assert.equal(origin("https://Preview.Example:443"), "https://preview.example");
  assert.equal(origin("http://localhost:8787/"), "http://localhost:8787");
  for (const bad of [
    "http://localhost:8787?x=1",
    "http://localhost:8787?",
    "http://localhost:8787/#top",
    "http://localhost:8787#",
    "http://localhost:8787/app",
    "http://localhost:8787/preview/../",
    "http://user:pw@localhost:8787",
    "ftp://localhost",
  ]) {
    assert.equal(origin(bad), null, bad);
  }
});

test("parseArgs: a flag is never taken as another flag's value", () => {
  assert.equal(parseArgs(["--live", "--record", "--target"]), null);
  assert.equal(parseArgs(["--live", "--site", "--target"]), null);
  assert.equal(parseArgs(["--from", "--live"]), null);
});

// A gate that passes when the build is not served would let an unseen build through.
test("--target: exit 1 when the site could not be read", async () => {
  const observe = async () => {
    throw new CouldNotCheck("http://localhost:8787/: fetch failed");
  };
  const { out, io } = quiet();
  assert.equal(await run(["--live", "--site", "neuron-basin", "--origin", "http://localhost:8787", "--target"], { ...io, observe }), 1);
  assert.match(out.join("\n"), /NOT READ: neuron-basin/);
});

test("--drift: exit 1 on CONFIG DRIFT and DRIFT lines, exit 0 when clean", async (t) => {
  const { contract, sites } = load();
  const data = JSON.parse(readFileSync(RECORDED, "utf8"));
  const drifted = structuredClone(data);
  drifted.sites["photon-mountain"].home.nav = drifted.sites["photon-mountain"].home.nav.filter((n) => n.label !== "Agencies");
  const file = tempFile(t, "recorded-drift.json", JSON.stringify(drifted));
  const bad = quiet();
  assert.equal(
    await run(["--from", file, "--drift"], {
      ...bad.io,
      checkConfig: () => ({ ok: false, issues: ["synthetic config mismatch"] }),
    }),
    1,
  );
  const badText = bad.out.join("\n");
  assert.match(badText, /CONFIG DRIFT: synthetic config mismatch/);
  assert.match(badText, /DRIFT: photon-mountain nav\/economic-development:/);

  const cleanObs = Object.fromEntries(
    sites.map((site) => {
      const obs = structuredClone(data.sites[site.id]);
      for (const link of contract.requiredNavLinks) {
        const href = site.region === null ? link.mainHref : link.regionHref;
        if (!obs.home.nav.some((n) => n.label === link.label)) {
          obs.home.nav.push({ label: link.label, href });
        }
        if (site.region === null) obs.paths[link.mainHref] = { status: 200 };
      }
      obs.feeds = Object.fromEntries(
        contract.dataFeeds.map((f) => [f, { status: 200, count: 10, idsHash: "abc12345" }]),
      );
      return [site.id, obs];
    }),
  );
  const cleanFile = tempFile(t, "clean-drift.json", JSON.stringify({ sites: cleanObs }));
  const good = quiet();
  assert.equal(
    await run(["--from", cleanFile, "--drift"], {
      ...good.io,
      checkConfig: () => ({ ok: true, issues: [] }),
    }),
    0,
  );
  assert.match(
    good.out.join("\n"),
    /Drift check: 0 config issues, 0 live parity\/data drift issues across 8 sites \(8 feeds checked\)\./,
  );
});

test("--live --site photon-mountain --drift fetches main as live reference without --origin override", async () => {
  const { contract, sites } = load();
  const data = JSON.parse(readFileSync(RECORDED, "utf8"));
  const calls = [];
  const observe = async (c, site, options) => {
    calls.push([site.id, options]);
    const obs = structuredClone(data.sites[site.id]);
    for (const link of contract.requiredNavLinks) {
      const href = site.region === null ? link.mainHref : link.regionHref;
      if (!obs.home.nav.some((n) => n.label === link.label)) {
        obs.home.nav.push({ label: link.label, href });
      }
      if (site.region === null) obs.paths[link.mainHref] = { status: 200 };
    }
    obs.feeds = Object.fromEntries(
      contract.dataFeeds.map((f) => [f, { status: 200, count: 5, idsHash: "deadbeef" }]),
    );
    return obs;
  };
  const { out, io } = quiet();
  assert.equal(
    await run(["--live", "--site", "photon-mountain", "--origin", "http://localhost:8787", "--drift"], {
      ...io,
      observe,
      checkConfig: () => ({ ok: true, issues: [] }),
    }),
    0,
  );
  assert.deepEqual(calls, [
    ["photon-mountain", { origin: "http://localhost:8787", includeFeeds: true }],
    ["main", { includeFeeds: true }],
  ]);
  assert.match(out.join("\n"), /Drift check: 0 config issues, 0 live parity\/data drift issues across 1 sites \(8 feeds checked\)\./);
  assert.ok(sites.some((s) => s.id === "main"));
});

test("--live --site photon-mountain --drift handles unread main reference (exit 1 with --target, exit 3 without)", async () => {
  const { contract } = load();
  const data = JSON.parse(readFileSync(RECORDED, "utf8"));
  const observe = async (c, site) => {
    if (site.id === "main") throw new CouldNotCheck("https://coloradostartups.org/: fetch failed");
    const obs = structuredClone(data.sites[site.id]);
    for (const link of contract.requiredNavLinks) {
      if (!obs.home.nav.some((n) => n.label === link.label)) obs.home.nav.push({ label: link.label, href: link.regionHref });
    }
    obs.feeds = Object.fromEntries(contract.dataFeeds.map((f) => [f, { status: 200, count: 5, idsHash: "deadbeef" }]));
    return obs;
  };
  const strict = quiet();
  assert.equal(
    await run(["--live", "--site", "photon-mountain", "--target", "--drift"], {
      ...strict.io,
      observe,
      checkConfig: () => ({ ok: true, issues: [] }),
    }),
    1,
  );
  const strictText = strict.out.join("\n");
  assert.match(strictText, /NOT READ: main/);
  assert.doesNotMatch(strictText, /DRIFT: main feed\/\*/);

  const nonStrict = quiet();
  assert.equal(
    await run(["--live", "--site", "photon-mountain", "--drift"], {
      ...nonStrict.io,
      observe,
      checkConfig: () => ({ ok: true, issues: [] }),
    }),
    3,
  );
  const nonStrictText = nonStrict.out.join("\n");
  assert.match(nonStrictText, /NOT READ: main/);
  assert.doesNotMatch(nonStrictText, /DRIFT: main feed\/\*/);
  assert.doesNotMatch(nonStrictText, /Drift check: 0 config issues/);
});
