// Fetches what the site contract grades on from one live site, and nothing else:
// a status per path, the home page's nav and links, and two facts from the map
// and stand-in pages. Read-only: every request is a GET with no body.

import { createHash } from "node:crypto";

import { homeFacts, pageFacts } from "./extract.mjs";

/** The site could not be read (network, timeout, 5xx). Not a grade: exit code 3. */
export class CouldNotCheck extends Error {}

const AGENT = "site-contract-check (+https://github.com/Colorado-Startups/website/tree/main/sites)";
const MAX_HOPS = 5;
// A wall, not an answer: refused, rate limited or asked to prove we are a person.
// None of these says whether the page exists, so none may become a grade.
const WALLS = new Set([401, 403, 407, 429]);
// Only the interstitial's own title. Cloudflare adds its challenge-platform script to
// healthy pages too, so the script, a class name or the word "captcha" proves nothing.
const CHALLENGE = /<title>\s*just a moment/i;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const AS_BROWSER = "text/html,*/*";
// What an MCP client sends. A browser's accept gets a redirect to the connect page instead.
const AS_AI_CLIENT = "application/json, text/event-stream";

async function get(url, accept, { fetchImpl, retries, backoffMs, timeoutMs }) {
  let last;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0) await sleep(backoffMs * attempt);
    try {
      const res = await fetchImpl(url, {
        method: "GET",
        redirect: "manual",
        headers: { "user-agent": AGENT, accept },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status < 500 && !WALLS.has(res.status)) return res;
      last = `HTTP ${res.status}`;
    } catch (err) {
      last = err?.message ?? String(err);
    }
  }
  throw new CouldNotCheck(`${url}: ${last}`);
}

/**
 * One path: its first status, where it redirects, where it lands and that page's body.
 * A redirect off the site is marked external and not followed. A redirect loop is
 * marked as one: it is the page's defect, not a reason to stop the check. A chain of
 * new URLs past MAX_HOPS, or a body that cannot be read, is CouldNotCheck.
 */
async function visit(origin, path, accept, opts) {
  let res = await get(origin + path, accept, opts);
  const record = { status: res.status };
  const seen = new Set([origin + path]);
  while (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
    const location = res.headers.get("location");
    record.location ??= location;
    const next = new URL(location, [...seen].at(-1));
    if (next.origin !== origin) {
      record.external = true;
      return { record, body: null };
    }
    if (seen.has(next.href)) {
      delete record.final;
      delete record.landed;
      record.loop = true;
      return { record, body: null };
    }
    // Past the limit the destination was never seen: not a loop, and not a grade.
    if (seen.size > MAX_HOPS) throw new CouldNotCheck(`${origin}${path}: more than ${MAX_HOPS} redirects`);
    seen.add(next.href);
    res = await get(next.href, accept, opts);
    record.final = res.status;
    record.landed = next.pathname;
  }
  const landed = record.final ?? record.status;
  // A page that lands on the home page has no body of its own to read.
  const ownPage = landed >= 200 && landed < 300 && !(record.landed === "/" && path !== "/");
  if (!ownPage) return { record, body: null };
  // fetch resolves when the headers arrive, so a stalled body fails here, after the retries.
  try {
    return { record, body: await res.text() };
  } catch (err) {
    throw new CouldNotCheck(`${origin}${path}: the body could not be read. ${err?.message ?? err}`);
  }
}

/**
 * Everything the grader needs for one site.
 * @returns {{site, origin, paths: Record<string, object>, home: object, pages: Record<string, object>}}
 */
export async function observeSite(contract, site, options = {}) {
  const opts = { fetchImpl: fetch, retries: 2, backoffMs: 1500, timeoutMs: 20000, ...options };
  // A build served locally is read the same way: pass its origin in place of the site's domain.
  // Normalise through URL so direct callers with uppercase hosts or default ports match redirect origins.
  const origin = opts.origin == null ? `https://${site.domain}` : new URL(opts.origin).origin;

  const home = await visit(origin, "/", AS_BROWSER, opts);
  if (home.body === null) throw new CouldNotCheck(`${origin}/: home page answered ${home.record.final ?? home.record.status}`);
  if (!/<title\b/i.test(home.body) || CHALLENGE.test(home.body)) {
    throw new CouldNotCheck(`${origin}/: the home page is not the site's own page (no title, or a bot challenge)`);
  }

  const standIns = Object.values(site.standIns ?? {});
  const readPages = new Set([...contract.surfaces.filter((s) => s.kind === "map").flatMap((s) => s.paths), ...standIns]);
  const all = new Set([...contract.surfaces.flatMap((s) => s.paths), contract.endpoint, ...standIns]);
  if (opts.includeFeeds && site.region === null) {
    for (const link of contract.requiredNavLinks ?? []) {
      if (link.mainHref) all.add(link.mainHref);
    }
  }

  const paths = {};
  const pages = {};
  for (const path of all) {
    const { record, body } = await visit(origin, path, path === contract.endpoint ? AS_AI_CLIENT : AS_BROWSER, opts);
    paths[path] = record;
    if (body !== null && readPages.has(path)) pages[path] = pageFacts(body);
  }
  const result = { site: site.id, origin, paths, home: homeFacts(home.body), pages };
  if (opts.includeFeeds) {
    const feeds = {};
    for (const feed of contract.dataFeeds ?? []) {
      const url = `${origin}/data/${feed}.json`;
      const res = await get(url, "application/json", opts);
      if (res.status >= 200 && res.status < 300) {
        let raw;
        try {
          raw = await res.text();
        } catch (err) {
          throw new CouldNotCheck(`${url}: the body could not be read. ${err?.message ?? err}`);
        }
        let rows;
        try {
          rows = JSON.parse(raw);
        } catch {
          feeds[feed] = { status: res.status, invalid: true };
          continue;
        }
        if (!Array.isArray(rows)) {
          feeds[feed] = { status: res.status, invalid: true };
          continue;
        }
        const entry = { status: res.status, count: rows.length };
        if (rows.every((r) => r && typeof r === "object" && typeof r.id === "string" && r.id.length > 0)) {
          const ids = rows.map((r) => r.id).sort();
          entry.idsHash = createHash("sha256").update(JSON.stringify(ids)).digest("hex");
        }
        feeds[feed] = entry;
      } else {
        feeds[feed] = { status: res.status };
      }
    }
    result.feeds = feeds;
  }
  return result;
}
