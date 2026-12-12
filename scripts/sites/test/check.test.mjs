import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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

test("exit 0 and the 16, 16, 31 grid on the recorded observations", async () => {
  const { out, io } = quiet();
  assert.equal(await run(["--from", RECORDED], io), 0);
  assert.match(out.join("\n"), /16 present, 16 partial, 31 missing of 63/);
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
  assert.equal(await run(["--live"], { ...io, observe: down }), 3);
  assert.equal(await run(["--from", "/nonexistent/observations.json"], io), 3);
});
