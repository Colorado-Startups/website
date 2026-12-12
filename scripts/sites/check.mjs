#!/usr/bin/env node
// The site contract check: nine surfaces on seven sites, graded and drawn as a grid.
//
//   node scripts/sites/check.mjs --live                 read the seven live sites, grade them,
//                                                       and fail if a cell fell below its baseline
//   node scripts/sites/check.mjs --live --record FILE   the same, and save what was observed
//   node scripts/sites/check.mjs --from FILE            grade a saved observation file, offline
//
// The contract is sites/contract.json; each site's domain, stand-in pages and baseline
// are in sites/<id>/site.json; the rules are in sites/README.md. Read-only: GET requests only.
// Where $GITHUB_STEP_SUMMARY is set, the grid is appended to it.
// Exit codes (04_tools/README.md): 0 clean, 1 a cell below its baseline, 2 usage error,
// 3 could not check (a site did not answer, refused, or the --from file is absent).
// An unsound sites/ folder is exit 1. A bug in the check throws, so CI goes red.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { compare, gradeSite } from "./lib/grade.mjs";
import { load } from "./lib/load.mjs";
import { CouldNotCheck, observeSite } from "./lib/observe.mjs";
import { renderGrid } from "./lib/report.mjs";

const USAGE = "usage: node scripts/sites/check.mjs (--live [--record FILE] | --from FILE)";

export function parseArgs(argv) {
  const args = { live: false, from: null, record: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--live") args.live = true;
    else if (argv[i] === "--from" && argv[i + 1]) args.from = argv[(i += 1)];
    else if (argv[i] === "--record" && argv[i + 1]) args.record = argv[(i += 1)];
    else return null;
  }
  if (args.live === Boolean(args.from)) return null;
  if (args.record && !args.live) return null;
  return args;
}

export async function run(argv, { log = console.log, warn = console.error, observe = observeSite, loadSites = load } = {}) {
  const args = parseArgs(argv);
  if (!args) {
    warn(USAGE);
    return 2;
  }

  // An unsound sites/ folder is this repo's own fault: red, never "could not check".
  let contract;
  let sites;
  try {
    ({ contract, sites } = loadSites());
  } catch (err) {
    warn(`site contract: ${err.message}`);
    return 1;
  }

  let observed;
  if (args.from) {
    let text;
    try {
      text = readFileSync(args.from, "utf8");
    } catch (err) {
      warn(`site contract: could not check. ${err.message}`);
      return 3;
    }
    try {
      observed = JSON.parse(text)?.sites;
      if (!observed || typeof observed !== "object" || Array.isArray(observed)) throw new Error("It has no sites object.");
    } catch (err) {
      warn(`site contract: ${args.from} is not an observation file. ${err.message}`);
      return 2;
    }
  } else {
    // One site that does not answer must not void the others: each is read on its own.
    // Only "a site did not answer" is exit 3. A bug in the check is thrown, so the run goes red.
    const all = await Promise.allSettled(sites.map((site) => observe(contract, site)));
    observed = {};
    all.forEach((result, i) => {
      if (result.status === "fulfilled") observed[sites[i].id] = result.value;
      else if (result.reason instanceof CouldNotCheck) warn(`site contract: could not check ${sites[i].id}. ${result.reason.message}`);
      else throw result.reason;
    });
  }

  if (args.record) {
    // A recording is the evidence for a baseline, so it is whole or it is not written.
    const missing = sites.filter((site) => !observed[site.id]).map((site) => site.id);
    if (missing.length) {
      warn(`site contract: not recorded. ${missing.join(", ")} could not be read, and a recording holds every site.`);
    } else {
      const recorded = new Date().toISOString().slice(0, 10);
      writeFileSync(args.record, `${JSON.stringify({ recorded, sites: observed }, null, 2)}\n`);
    }
  }

  const grid = {};
  const below = [];
  const above = [];
  const unread = [];
  for (const site of sites) {
    if (!observed[site.id]) {
      unread.push(site.id);
      continue;
    }
    grid[site.id] = gradeSite(contract, site, observed[site.id]);
    const moved = compare(site, grid[site.id]);
    below.push(...moved.below.map((m) => ({ site: site.id, ...m })));
    above.push(...moved.above.map((m) => ({ site: site.id, ...m })));
  }

  const lines = [renderGrid(contract, sites, grid)];
  for (const id of unread) lines.push(`- NOT READ: ${id} has no observations, so its cells are not graded.`);
  for (const m of below) lines.push(`- FELL: ${m.site} ${m.surface} was ${m.baseline}, is ${m.now}.`);
  for (const m of above) lines.push(`- ROSE: ${m.site} ${m.surface} was ${m.baseline}, is ${m.now}. Raise the baseline in sites/${m.site}/site.json.`);
  const report = lines.join("\n");
  log(report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Site contract\n\n${report}\n`);
  // A fallen cell on a site that answered outranks a site that could not be read.
  if (below.length) return 1;
  return unread.length ? 3 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = await run(process.argv.slice(2));
}
