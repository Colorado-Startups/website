import assert from "node:assert/strict";
import { test } from "node:test";

import { CouldNotCheck, observeSite } from "../lib/observe.mjs";

const contract = {
  surfaces: [
    { id: "resources", label: "Resources", kind: "tab", paths: ["/resources/"] },
    { id: "map", label: "Map", kind: "map", paths: ["/map/"] },
    { id: "search", label: "Search", kind: "search", paths: ["/search/"] },
  ],
  endpoint: "/mcp",
};
const site = { id: "x", domain: "x.example", standIns: { search: "/directory/" } };
const HOME = "<title>X</title>";

function fakeFetch(routes) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, method: init?.method ?? "GET", redirect: init?.redirect });
    const route = routes[url];
    if (!route) return new Response("not found", { status: 404 });
    if (route instanceof Error) throw route;
    return new Response(route.body ?? "", { status: route.status ?? 200, headers: route.headers ?? {} });
  };
  impl.calls = calls;
  return impl;
}

test("observeSite records each path, follows a same-site redirect and reads the pages it grades", async () => {
  const fetchImpl = fakeFetch({
    "https://x.example/": { body: `<title>X</title><nav aria-label="Main"><a href="/map/">Map</a></nav>` },
    "https://x.example/resources/": { status: 301, headers: { location: "/canvas/" } },
    "https://x.example/canvas/": { body: "ok" },
    "https://x.example/map/": { body: `<div data-live-map></div>` },
    "https://x.example/directory/": { body: `<input type="search">` },
    "https://x.example/mcp": { status: 405 },
  });
  const obs = await observeSite(contract, site, { fetchImpl, retries: 0 });
  assert.equal(obs.site, "x");
  assert.equal(obs.origin, "https://x.example");
  assert.deepEqual(obs.paths["/resources/"], { status: 301, location: "/canvas/", final: 200, landed: "/canvas/" });
  assert.deepEqual(obs.paths["/map/"], { status: 200 });
  assert.deepEqual(obs.paths["/search/"], { status: 404 });
  assert.deepEqual(obs.paths["/mcp"], { status: 405 });
  assert.deepEqual(obs.home.nav, [{ label: "Map", href: "/map/" }]);
  assert.deepEqual(obs.pages["/map/"], { liveMap: true, filter: false });
  assert.deepEqual(obs.pages["/directory/"], { liveMap: false, filter: true });
  assert.ok(fetchImpl.calls.every((c) => c.method === "GET" && c.redirect === "manual"));
});

test("a redirect that leaves the site is marked external and not followed", async () => {
  const fetchImpl = fakeFetch({
    "https://x.example/": { body: HOME },
    "https://x.example/search/": { status: 302, headers: { location: "https://forms.example/q" } },
  });
  const obs = await observeSite(contract, site, { fetchImpl, retries: 0 });
  assert.deepEqual(obs.paths["/search/"], { status: 302, location: "https://forms.example/q", external: true });
  assert.ok(!fetchImpl.calls.some((c) => new URL(c.url).host === "forms.example"));
});

test("a network failure or a 5xx is CouldNotCheck, never a grade", async () => {
  const down = fakeFetch({ "https://x.example/": new TypeError("fetch failed") });
  await assert.rejects(observeSite(contract, site, { fetchImpl: down, retries: 0 }), CouldNotCheck);
  const broken = fakeFetch({ "https://x.example/": { body: HOME }, "https://x.example/map/": { status: 503 } });
  await assert.rejects(observeSite(contract, site, { fetchImpl: broken, retries: 0 }), CouldNotCheck);
});

test("a failed fetch is retried before it gives up", async () => {
  let homeTries = 0;
  const fetchImpl = async (url) => {
    if (url === "https://x.example/" && homeTries++ === 0) throw new TypeError("fetch failed");
    return new Response(HOME, { status: url.endsWith("/") && url !== "https://x.example/" ? 404 : 200 });
  };
  const obs = await observeSite(contract, site, { fetchImpl, retries: 1, backoffMs: 0 });
  assert.equal(homeTries, 2);
  assert.equal(obs.paths["/map/"].status, 404);
});

// A live /mcp sends a browser (accept: text/html) to the connect page with a 303,
// and answers an AI client with 405 on GET. The probe must ask as the client does.
test("the endpoint is asked as an AI client, every page as a browser", async () => {
  const seen = {};
  const fetchImpl = async (url, init) => {
    seen[new URL(url).pathname] = init.headers.accept;
    return new Response(HOME, { status: url.endsWith("/mcp") ? 405 : 200 });
  };
  const obs = await observeSite(contract, site, { fetchImpl, retries: 0 });
  assert.equal(obs.paths["/mcp"].status, 405);
  assert.doesNotMatch(seen["/mcp"], /text\/html|\*\/\*/);
  assert.match(seen["/mcp"], /application\/json/);
  assert.match(seen["/map/"], /text\/html/);
});

// A wall is not a grade. A refused request or a bot challenge says nothing about
// whether the page exists, so it must stop the check, never read as "missing".
test("a refused request (401, 403, 407) is CouldNotCheck, not a missing page", async () => {
  for (const status of [401, 403, 407]) {
    const fetchImpl = fakeFetch({ "https://x.example/": { body: "<title>x</title>" }, "https://x.example/map/": { status } });
    await assert.rejects(observeSite(contract, site, { fetchImpl, retries: 0 }), CouldNotCheck, `status ${status}`);
  }
});

test("a bot challenge served as the home page is CouldNotCheck", async () => {
  const challenge = `<html><head><title>Just a moment...</title></head><body><div id="cf-chl-widget"></div></body></html>`;
  const fetchImpl = fakeFetch({ "https://x.example/": { body: challenge } });
  await assert.rejects(observeSite(contract, site, { fetchImpl, retries: 0 }), CouldNotCheck);
});

// A page that redirects to the home page is a soft 404. The grader needs to see where it landed.
test("a redirect records the path it landed on", async () => {
  const fetchImpl = fakeFetch({
    "https://x.example/": { body: HOME },
    "https://x.example/map/": { status: 302, headers: { location: "/" } },
  });
  const obs = await observeSite(contract, site, { fetchImpl, retries: 0 });
  assert.deepEqual(obs.paths["/map/"], { status: 302, location: "/", final: 200, landed: "/" });
  assert.equal(obs.pages["/map/"], undefined, "the home page's body is not the map page's");
});

test("a redirect loop is recorded as a loop, a defect of the page, and the check goes on", async () => {
  const fetchImpl = fakeFetch({
    "https://x.example/": { body: HOME },
    "https://x.example/map/": { status: 301, headers: { location: "/map/" } },
  });
  const obs = await observeSite(contract, site, { fetchImpl, retries: 0 });
  assert.deepEqual(obs.paths["/map/"], { status: 301, location: "/map/", loop: true });
  assert.equal(obs.paths["/search/"].status, 404);
});

// Cloudflare adds its challenge-platform script to healthy pages, and a form may say
// "captcha". Neither is a challenge page: only the interstitial's own title is.
test("a healthy home page that carries Cloudflare's script or the word captcha is read", async () => {
  const healthy = `<html><head><title>X</title></head><body>
    <nav aria-label="Main"><a href="/map/">Map</a></nav>
    <p>This form is protected by a captcha.</p>
    <script src="/cdn-cgi/challenge-platform/h/g/scripts/jsd/main.js"></script><div class="cf-chl-note"></div></body></html>`;
  const fetchImpl = fakeFetch({ "https://x.example/": { body: healthy } });
  const obs = await observeSite(contract, site, { fetchImpl, retries: 0 });
  assert.deepEqual(obs.home.nav, [{ label: "Map", href: "/map/" }]);
});

// fetch resolves when the headers arrive, so a stalled body fails later, outside the retry.
test("a body that fails after its headers arrived is CouldNotCheck", async () => {
  const fetchImpl = async (url) => {
    if (url !== "https://x.example/map/") return new Response(HOME, { status: url === "https://x.example/" ? 200 : 404 });
    return {
      status: 200,
      headers: new Headers(),
      text: async () => {
        throw new DOMException("The operation timed out.", "TimeoutError");
      },
    };
  };
  await assert.rejects(observeSite(contract, site, { fetchImpl, retries: 0 }), CouldNotCheck);
});

const chain = (hops) => {
  const routes = { "https://x.example/": { body: HOME }, [`https://x.example/r${hops}/`]: { body: "ok" } };
  for (let i = 0; i < hops; i += 1) {
    const from = i === 0 ? "https://x.example/map/" : `https://x.example/r${i}/`;
    routes[from] = { status: 301, headers: { location: `/r${i + 1}/` } };
  }
  return fakeFetch(routes);
};

test("five new hops are followed to the page they end on", async () => {
  const obs = await observeSite(contract, site, { fetchImpl: chain(5), retries: 0 });
  assert.deepEqual(obs.paths["/map/"], { status: 301, location: "/r1/", final: 200, landed: "/r5/" });
});

// Past the limit the destination was never seen, so the chain is not a loop and not a grade.
test("a chain of new URLs past the hop limit is CouldNotCheck, not a loop", async () => {
  await assert.rejects(observeSite(contract, site, { fetchImpl: chain(6), retries: 0 }), CouldNotCheck);
});

test("an origin option replaces the site's own domain, for a build served locally", async () => {
  const fetchImpl = fakeFetch({ "http://localhost:8787/": { body: HOME } });
  const obs = await observeSite(contract, site, { fetchImpl, retries: 0, origin: "http://localhost:8787" });
  assert.equal(obs.origin, "http://localhost:8787");
  assert.ok(fetchImpl.calls.every((c) => new URL(c.url).host === "localhost:8787"));
});

test("observeSite normalises origin for direct callers so same-origin redirects follow", async () => {
  const fetchImpl = fakeFetch({
    "http://localhost/": { body: HOME },
    "http://localhost/map/": { status: 301, headers: { location: "/live-map/" } },
    "http://localhost/live-map/": { body: `<div data-live-map></div>` },
  });
  const obs = await observeSite(contract, site, { fetchImpl, retries: 0, origin: "HTTP://Localhost:80/" });
  assert.equal(obs.origin, "http://localhost");
  assert.deepEqual(obs.paths["/map/"], { status: 301, location: "/live-map/", final: 200, landed: "/live-map/" });
});

test("observeSite with includeFeeds records counts, idsHash, 404s, and checks mainHref on main", async () => {
  const feedContract = {
    ...contract,
    requiredNavLinks: [
      { id: "econ", label: "Economic Dev & SBDC", mainHref: "/economic-development/", regionHref: "https://x.example/economic-development/" },
    ],
    dataFeeds: ["companies", "missing-feed", "no-ids"],
  };
  const mainSite = { id: "main", domain: "x.example", region: null };
  const fetchImpl = fakeFetch({
    "https://x.example/": { body: HOME },
    "https://x.example/economic-development/": { status: 200, body: "<title>ED</title>" },
    "https://x.example/data/companies.json": { status: 200, body: JSON.stringify([{ id: "b" }, { id: "a" }]) },
    "https://x.example/data/no-ids.json": { status: 200, body: JSON.stringify([{ name: "no-id" }]) },
  });
  const obs = await observeSite(feedContract, mainSite, { fetchImpl, retries: 0, includeFeeds: true });
  assert.deepEqual(obs.paths["/economic-development/"], { status: 200 });
  assert.equal(obs.feeds.companies.status, 200);
  assert.equal(obs.feeds.companies.count, 2);
  assert.match(obs.feeds.companies.idsHash, /^[a-f0-9]{64}$/);
  assert.deepEqual(obs.feeds["missing-feed"], { status: 404 });
  assert.deepEqual(obs.feeds["no-ids"], { status: 200, count: 1 });

  const brokenFeedFetch = fakeFetch({
    "https://x.example/": { body: HOME },
    "https://x.example/data/companies.json": { status: 503 },
  });
  await assert.rejects(
    observeSite(feedContract, mainSite, { fetchImpl: brokenFeedFetch, retries: 0, includeFeeds: true }),
    CouldNotCheck,
  );

  const stalledFeedFetch = async (url) => {
    if (url !== "https://x.example/data/companies.json") return new Response(HOME, { status: 200 });
    return {
      status: 200,
      headers: new Headers(),
      text: async () => {
        throw new DOMException("The operation timed out.", "TimeoutError");
      },
    };
  };
  await assert.rejects(
    observeSite(feedContract, mainSite, { fetchImpl: stalledFeedFetch, retries: 0, includeFeeds: true }),
    CouldNotCheck,
  );
});
