#!/usr/bin/env node
// The site contract check: nine surfaces on seven sites, graded and drawn as a grid.
//
//   node scripts/sites/check.mjs --live                 read the seven live sites, grade them,
//                                                       and fail if a cell fell below its baseline
//   node scripts/sites/check.mjs --live --record FILE   the same, and save what was observed
//   node scripts/sites/check.mjs --from FILE            grade a saved observation file, offline
//
//   --site ID       grade only this site (repeat for more)
//   --origin URL    with --live and one --site: read that site from URL, such as a build served locally
//   --target        fail unless every graded cell is present at the contract path and label
//
// The contract is sites/contract.json; each site's domain, stand-in pages and baseline
// are in sites/<id>/site.json; the rules are in sites/README.md. Read-only: GET requests only.
// Where $GITHUB_STEP_SUMMARY is set, the grid is appended to it.
// Exit codes (04_tools/README.md): 0 clean, 1 a cell below its baseline or short of --target, 2 usage error,
// 3 could not check (a site did not answer, refused, or the --from file is absent).
// An unsound sites/ folder is exit 1. A bug in the check throws, so CI goes red.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { checkConfigDrift, checkLiveDrift } from "./lib/drift.mjs";
import { compare, gradeSite } from "./lib/grade.mjs";
import { load } from "./lib/load.mjs";
import { CouldNotCheck, observeSite } from "./lib/observe.mjs";
import { renderGrid } from "./lib/report.mjs";

const USAGE =
  "usage: node scripts/sites/check.mjs (--live [--record FILE] | --from FILE) [--site ID]... [--origin URL] [--target] [--drift]";

// The origin in the form a URL reports it, or null. A redirect's origin is compared with it,
// so "http://localhost:80" must become "http://localhost". No path, query, fragment or sign-in.
function bareOrigin(value) {
  if (!/^https?:\/\/[^/?#\s@]+\/?$/i.test(value)) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const bare = /^https?:$/.test(url.protocol) && url.pathname === "/" && !url.search && !url.hash && !url.username && !url.password;
  return bare ? url.origin : null;
}

const TAKES_VALUE = { "--from": "from", "--record": "record", "--origin": "origin", "--site": "sites" };

export function parseArgs(argv) {
  const args = { live: false, from: null, record: null, sites: [], origin: null, target: false, drift: false };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "--live") args.live = true;
    else if (flag === "--target") args.target = true;
    else if (flag === "--drift") args.drift = true;
    else if (flag in TAKES_VALUE) {
      const value = argv[(i += 1)];
      // A flag is never another flag's value.
      if (!value || value.startsWith("--")) return null;
      if (flag === "--site") args.sites.push(value);
      else args[TAKES_VALUE[flag]] = value;
    } else return null;
  }
  if (args.live === Boolean(args.from)) return null;
  if (args.record && !args.live) return null;
  // A recording is the evidence for every site's baseline, so it never holds a subset.
  if (args.record && args.sites.length) return null;
  if (args.origin) {
    if (!(args.live && args.sites.length === 1)) return null;
    args.origin = bareOrigin(args.origin);
    if (!args.origin) return null;
  }
  return args;
}

export async function run(
  argv,
  { log = console.log, warn = console.error, observe = observeSite, loadSites = load, checkConfig = checkConfigDrift } = {},
) {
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
  const allSites = sites;
  if (args.sites.length) {
    const unknown = args.sites.filter((id) => !sites.some((site) => site.id === id));
    if (unknown.length) {
      warn(`site contract: no site "${unknown.join('", "')}". The sites are ${sites.map((site) => site.id).join(", ")}.`);
      return 2;
    }
    sites = sites.filter((site) => args.sites.includes(site.id));
  }
  const options = args.origin ? { origin: args.origin } : undefined;
  const needMainRef =
    args.live && args.drift && args.sites.length > 0 && sites.some((s) => s.region !== null) && !sites.some((s) => s.id === "main");
  const mainRefSite = needMainRef ? allSites.find((s) => s.id === "main") : undefined;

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
    const siteOpts = args.drift ? { ...(options ?? {}), includeFeeds: true } : options;
    const targets = mainRefSite ? [...sites, mainRefSite] : sites;
    const all = await Promise.allSettled(
      targets.map((site) => {
        const optsForSite =
          mainRefSite && site.id === "main" ? { includeFeeds: true } : siteOpts;
        return optsForSite ? observe(contract, site, optsForSite) : observe(contract, site);
      }),
    );
    observed = {};
    all.forEach((result, i) => {
      if (result.status === "fulfilled") observed[targets[i].id] = result.value;
      else if (result.reason instanceof CouldNotCheck) warn(`site contract: could not check ${targets[i].id}. ${result.reason.message}`);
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
  const short = [];
  for (const site of sites) {
    if (!observed[site.id]) {
      unread.push(site.id);
      continue;
    }
    grid[site.id] = gradeSite(contract, site, observed[site.id]);
    const moved = compare(site, grid[site.id]);
    below.push(...moved.below.map((m) => ({ site: site.id, ...m })));
    above.push(...moved.above.map((m) => ({ site: site.id, ...m })));
    if (args.target) {
      for (const [surface, cell] of Object.entries(grid[site.id])) {
        if (!cell.conforms) short.push({ site: site.id, surface, grade: cell.grade });
      }
    }
  }

  const lines = [renderGrid(contract, sites, grid)];
  for (const id of unread) lines.push(`- NOT READ: ${id} has no observations, so its cells are not graded.`);
  for (const m of below) lines.push(`- FELL: ${m.site} ${m.surface} was ${m.baseline}, is ${m.now}.`);
  // Against the target, a rise is the point of the run, and the baseline moves once the build is live.
  if (!args.target) {
    for (const m of above) lines.push(`- ROSE: ${m.site} ${m.surface} was ${m.baseline}, is ${m.now}. Raise the baseline in sites/${m.site}/site.json.`);
  }
  for (const m of short) {
    lines.push(`- SHORT: ${m.site} ${m.surface} is ${m.grade}${m.grade === "present" ? ", but not at the contract path and label" : ""}.`);
  }
  let configIssues = [];
  let liveDrift = { issues: [], checkedSites: 0, checkedFeeds: 0 };
  if (args.drift) {
    if ((mainRefSite || (args.from && sites.some((s) => s.region !== null))) && !observed.main && !unread.includes("main")) {
      unread.push("main");
      lines.push("- NOT READ: main has no observations, so feed drift cannot be checked.");
    }
    const cfg = checkConfig();
    configIssues = cfg.issues;
    liveDrift = checkLiveDrift(contract, sites, observed);
    for (const issue of configIssues) lines.push(`- CONFIG DRIFT: ${issue}`);
    for (const d of liveDrift.issues) lines.push(`- DRIFT: ${d.site} ${d.kind}/${d.id}: ${d.detail}`);
    if (configIssues.length === 0 && liveDrift.issues.length === 0 && unread.length === 0) {
      lines.push(
        `Drift check: 0 config issues, 0 live parity/data drift issues across ${liveDrift.checkedSites} sites (${liveDrift.checkedFeeds} feeds checked).`,
      );
    }
  }
  const report = lines.join("\n");
  log(report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Site contract\n\n${report}\n`);
  // A fallen cell on a site that answered outranks a site that could not be read.
  // Against the target an unread site fails too: a gate must not pass a build nobody saw.
  if (below.length || short.length || configIssues.length || liveDrift.issues.length || (args.target && unread.length)) return 1;
  return unread.length ? 3 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = await run(process.argv.slice(2));
}
