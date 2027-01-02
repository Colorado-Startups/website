// Offline config drift checks and live nav/feed parity checks across
// coloradostartups.org and all seven regional .co Worker sites.
// Uses Node built-ins only so site-contract.yml runs without npm ci.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { answers } from "./grade.mjs";
import { ROOT, SITES_DIR, load } from "./load.mjs";

const sameLabel = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
const sameStringArray = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]);

function readJsonSafe(file, issues, label) {
  if (!existsSync(file)) {
    issues.push(`${label} is missing`);
    return null;
  }
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    issues.push(`${label} is not valid JSON: ${err.message}`);
    return null;
  }
}

function parseQuotedList(matchText) {
  return [...matchText.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

function setsEqual(a, b) {
  return a.size === b.size && [...a].every((v) => b.has(v));
}

function regionHrefMatchesFile(navText, regionHref) {
  if (navText.includes(regionHref)) return true;
  if (regionHref.startsWith("https://coloradostartups.org/")) {
    const pathname = regionHref.slice("https://coloradostartups.org".length);
    return navText.includes(pathname);
  }
  return false;
}

/**
 * Checks offline config/source parity across sites/, packages/shared,
 * data/regions/, scripts/sources/pull.mjs, region/src/nav.ts, and site nav.
 * @returns {{ ok: boolean, issues: string[] }}
 */
export function checkConfigDrift({ root = ROOT, sitesDir = SITES_DIR } = {}) {
  const issues = [];
  let contract;
  let sites;
  try {
    ({ contract, sites } = load(sitesDir));
  } catch (err) {
    return { ok: false, issues: [err.message] };
  }

  const regionalSites = sites.filter((s) => s.region !== null);
  const regionalIds = new Set(regionalSites.map((s) => s.id));

  // 1. packages/shared/src/regions.ts matches the 7 regional sites and domains.
  const regionsTsPath = join(root, "packages/shared/src/regions.ts");
  if (!existsSync(regionsTsPath)) {
    issues.push("packages/shared/src/regions.ts is missing");
  } else {
    const regionsTs = readFileSync(regionsTsPath, "utf8");
    const idsMatch = regionsTs.match(/export\s+const\s+REGION_IDS\s*=\s*\[([^\]]+)\]/);
    if (!idsMatch) {
      issues.push("packages/shared/src/regions.ts is missing REGION_IDS");
    } else {
      const tsIds = parseQuotedList(idsMatch[1]);
      if (!setsEqual(new Set(tsIds), regionalIds)) {
        issues.push(
          `REGION_IDS [${tsIds.join(", ")}] does not match sites/ regional ids [${[...regionalIds].join(", ")}]`,
        );
      }
    }
    for (const site of regionalSites) {
      const row = regionsTs.match(new RegExp(`"${site.region}":\\s*\\{[^}]*\\bdomain:\\s*"([^"]+)"`));
      if (!row) issues.push(`REGION_META has no domain for ${site.region}`);
      else if (row[1] !== site.domain) {
        issues.push(`sites/${site.id}/site.json domain "${site.domain}" != REGION_META domain "${row[1]}"`);
      }
    }
  }

  // 2. data/regions/*.yaml matches the 7 regional site IDs.
  const dataRegionsDir = join(root, "data/regions");
  if (!existsSync(dataRegionsDir)) {
    issues.push("data/regions/ directory is missing");
  } else {
    const yamlIds = new Set(
      readdirSync(dataRegionsDir)
        .filter((f) => f.endsWith(".yaml"))
        .map((f) => f.slice(0, -".yaml".length)),
    );
    if (!setsEqual(yamlIds, regionalIds)) {
      issues.push(
        `data/regions/*.yaml [${[...yamlIds].sort().join(", ")}] does not match sites/ regional ids [${[...regionalIds].sort().join(", ")}]`,
      );
    }
  }

  // 3. Every regional wrangler.jsonc and pack/anchors.json aligns with contract and peers.
  let baselineWrangler = null;
  for (const site of regionalSites) {
    const label = `sites/${site.id}/wrangler.jsonc`;
    const cfg = readJsonSafe(join(sitesDir, site.id, "wrangler.jsonc"), issues, label);
    if (cfg) {
      if (cfg.vars?.CS_REGION !== site.id) issues.push(`${label} vars.CS_REGION is "${cfg.vars?.CS_REGION}", expected "${site.id}"`);
      if (cfg.vars?.CS_SITE_DOMAIN !== site.domain) {
        issues.push(`${label} vars.CS_SITE_DOMAIN is "${cfg.vars?.CS_SITE_DOMAIN}", expected "${site.domain}"`);
      }
      const hasCustomDomain =
        Array.isArray(cfg.routes) && cfg.routes.some((r) => r?.pattern === site.domain && r?.custom_domain === true);
      if (!hasCustomDomain) issues.push(`${label} routes missing custom_domain entry for "${site.domain}"`);
      if (cfg.workers_dev !== false) issues.push(`${label} workers_dev must be false`);
      if (cfg.main !== "../../region/worker/index.ts") issues.push(`${label} main is "${cfg.main}", expected "../../region/worker/index.ts"`);
      if (cfg.assets?.directory !== "../../region/dist") {
        issues.push(`${label} assets.directory is "${cfg.assets?.directory}", expected "../../region/dist"`);
      }
      if (cfg.assets?.binding !== "ASSETS") issues.push(`${label} assets.binding is "${cfg.assets?.binding}", expected "ASSETS"`);
      if (!sameStringArray(cfg.assets?.run_worker_first, [
        "/mcp",
        "/mcp/*",
        "/.well-known/oauth-protected-resource",
        "/.well-known/oauth-protected-resource/*",
        "/.well-known/mcp/server-card.json",
      ])) {
        issues.push(
          `${label} assets.run_worker_first must be ["/mcp", "/mcp/*", "/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/*", "/.well-known/mcp/server-card.json"]`,
        );
      }
      const hasAuthService =
        Array.isArray(cfg.services) &&
        cfg.services.some((s) => s?.binding === "AUTH" && s?.service === "coloradostartups-site");
      if (!hasAuthService) {
        issues.push(`${label} services missing AUTH binding to coloradostartups-site`);
      }
      if (cfg.assets?.html_handling !== "auto-trailing-slash") {
        issues.push(`${label} assets.html_handling is "${cfg.assets?.html_handling}", expected "auto-trailing-slash"`);
      }
      if (cfg.assets?.not_found_handling !== "404-page") {
        issues.push(`${label} assets.not_found_handling is "${cfg.assets?.not_found_handling}", expected "404-page"`);
      }
      if (!baselineWrangler) {
        baselineWrangler = { id: site.id, cfg };
      } else {
        if (cfg.account_id !== baselineWrangler.cfg.account_id) {
          issues.push(`${label} account_id "${cfg.account_id}" differs from ${baselineWrangler.id} "${baselineWrangler.cfg.account_id}"`);
        }
        if (cfg.compatibility_date !== baselineWrangler.cfg.compatibility_date) {
          issues.push(
            `${label} compatibility_date "${cfg.compatibility_date}" differs from ${baselineWrangler.id} "${baselineWrangler.cfg.compatibility_date}"`,
          );
        }
        if (!sameStringArray(cfg.compatibility_flags, baselineWrangler.cfg.compatibility_flags)) {
          issues.push(
            `${label} compatibility_flags ${JSON.stringify(cfg.compatibility_flags)} differs from ${baselineWrangler.id} ${JSON.stringify(baselineWrangler.cfg.compatibility_flags)}`,
          );
        }
      }
    }

    const anchorsLabel = `sites/${site.id}/pack/anchors.json`;
    const anchors = readJsonSafe(join(sitesDir, site.id, "pack/anchors.json"), issues, anchorsLabel);
    if (anchors) {
      if (anchors.region !== site.id) issues.push(`${anchorsLabel} region is "${anchors.region}", expected "${site.id}"`);
      if (!Array.isArray(anchors.anchors) || anchors.anchors.length === 0) {
        issues.push(`${anchorsLabel} anchors must be a non-empty array`);
      }
    }
  }

  // 4. scripts/sources/pull.mjs FILES matches contract.dataFeeds in order.
  if (Array.isArray(contract.dataFeeds)) {
    const pullPath = join(root, "scripts/sources/pull.mjs");
    if (!existsSync(pullPath)) {
      issues.push("scripts/sources/pull.mjs is missing");
    } else {
      const pullSrc = readFileSync(pullPath, "utf8");
      const filesMatch = pullSrc.match(/export\s+const\s+FILES\s*=\s*\[([^\]]+)\]/);
      if (!filesMatch) {
        issues.push("scripts/sources/pull.mjs is missing export const FILES");
      } else {
        const pullFiles = parseQuotedList(filesMatch[1]);
        if (!sameStringArray(pullFiles, contract.dataFeeds)) {
          issues.push(
            `scripts/sources/pull.mjs FILES [${pullFiles.join(", ")}] does not match contract.dataFeeds [${contract.dataFeeds.join(", ")}]`,
          );
        }
      }
    }
  }

  // 5. Required nav parity links appear in both main and region nav sources.
  if (Array.isArray(contract.requiredNavLinks) && contract.requiredNavLinks.length > 0) {
    const regionNavPath = join(root, "region/src/nav.ts");
    const mainNavPath = join(root, "site/src/components/ui/nav.ts");
    const regionNav = existsSync(regionNavPath) ? readFileSync(regionNavPath, "utf8") : null;
    const mainNav = existsSync(mainNavPath) ? readFileSync(mainNavPath, "utf8") : null;
    if (regionNav === null) issues.push("region/src/nav.ts is missing");
    if (mainNav === null) issues.push("site/src/components/ui/nav.ts is missing");
    for (const link of contract.requiredNavLinks) {
      if (mainNav !== null) {
        if (!mainNav.includes(link.label)) issues.push(`site/src/components/ui/nav.ts missing label "${link.label}"`);
        if (!mainNav.includes(link.mainHref)) issues.push(`site/src/components/ui/nav.ts missing href "${link.mainHref}"`);
      }
      if (regionNav !== null) {
        if (!regionNav.includes(link.label)) issues.push(`region/src/nav.ts missing label "${link.label}"`);
        if (!regionHrefMatchesFile(regionNav, link.regionHref)) {
          issues.push(`region/src/nav.ts missing href "${link.regionHref}"`);
        }
      }
    }
  }

  return { ok: issues.length === 0, issues };
}

/**
 * Compares live observations for main and regional sites against requiredNavLinks
 * and dataFeeds in sites/contract.json.
 * @returns {{ issues: Array<{site: string, kind: "nav"|"feed", id: string, detail: string}>, checkedSites: number, checkedFeeds: number }}
 */
export function checkLiveDrift(contract, sites, observed) {
  const issues = [];
  const requiredLinks = contract.requiredNavLinks ?? [];
  const dataFeeds = contract.dataFeeds ?? [];
  const presentSites = sites.filter((s) => Boolean(observed[s.id]));

  for (const site of presentSites) {
    const obs = observed[site.id];
    const navItems = obs.home?.nav ?? [];
    for (const link of requiredLinks) {
      const expectedHref = site.region === null ? link.mainHref : link.regionHref;
      const matched = navItems.filter((item) => sameLabel(item.label, link.label));
      if (matched.length === 0) {
        issues.push({
          site: site.id,
          kind: "nav",
          id: link.id,
          detail: `missing nav link "${link.label}" -> ${expectedHref}`,
        });
      } else if (!matched.some((item) => item.href === expectedHref)) {
        issues.push({
          site: site.id,
          kind: "nav",
          id: link.id,
          detail: `nav link "${link.label}" points to ${matched.map((m) => m.href).join(", ")}, expected ${expectedHref}`,
        });
      }
      if (site.region === null) {
        if (!obs.paths || !Object.hasOwn(obs.paths, link.mainHref)) {
          issues.push({
            site: site.id,
            kind: "nav",
            id: link.id,
            detail: `${link.mainHref} was not observed`,
          });
        } else if (!answers(obs, link.mainHref)) {
          issues.push({
            site: site.id,
            kind: "nav",
            id: link.id,
            detail: `${link.mainHref} did not answer 2xx`,
          });
        }
      }
    }
  }

  let checkedFeeds = 0;
  const mainFeeds = observed.main?.feeds;
  if (dataFeeds.length > 0 && observed.main) {
    if (!mainFeeds) {
      issues.push({
        site: "main",
        kind: "feed",
        id: "*",
        detail: "missing main open-data feed observations required for parity comparison",
      });
    } else {
      const regionalPresent = presentSites.filter((s) => s.region !== null);
      for (const feed of dataFeeds) {
        checkedFeeds += 1;
        const mainFeed = mainFeeds[feed];
        if (!mainFeed || mainFeed.status !== 200 || !Number.isInteger(mainFeed.count)) {
          issues.push({
            site: "main",
            kind: "feed",
            id: feed,
            detail: `/data/${feed}.json status ${mainFeed?.status ?? "missing"}${mainFeed?.invalid ? " (invalid JSON array)" : ""}`,
          });
          continue;
        }
        if (typeof mainFeed.idsHash !== "string" || mainFeed.idsHash.length === 0) {
          issues.push({
            site: "main",
            kind: "feed",
            id: feed,
            detail: `/data/${feed}.json is missing a valid record ID hash (${mainFeed.count} records)`,
          });
          continue;
        }
        for (const site of regionalPresent) {
          const regFeed = observed[site.id].feeds?.[feed];
          if (!regFeed || regFeed.status !== 200 || !Number.isInteger(regFeed.count)) {
            issues.push({
              site: site.id,
              kind: "feed",
              id: feed,
              detail: `/data/${feed}.json status ${regFeed?.status ?? "missing"}${regFeed?.invalid ? " (invalid JSON array)" : ""} (main has ${mainFeed.count} records)`,
            });
          } else if (regFeed.count !== mainFeed.count) {
            issues.push({
              site: site.id,
              kind: "feed",
              id: feed,
              detail: `/data/${feed}.json has ${regFeed.count} records, main has ${mainFeed.count}`,
            });
          } else if (typeof regFeed.idsHash !== "string" || regFeed.idsHash.length === 0) {
            issues.push({
              site: site.id,
              kind: "feed",
              id: feed,
              detail: `/data/${feed}.json is missing a valid record ID hash (${regFeed.count} records)`,
            });
          } else if (regFeed.idsHash !== mainFeed.idsHash) {
            issues.push({
              site: site.id,
              kind: "feed",
              id: feed,
              detail: `/data/${feed}.json IDs differ from main (${regFeed.count} records, ${regFeed.idsHash.slice(0, 8)} != ${mainFeed.idsHash.slice(0, 8)})`,
            });
          }
        }
      }
    }
  }

  return { issues, checkedSites: presentSites.length, checkedFeeds };
}
