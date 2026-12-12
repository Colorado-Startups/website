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
    "https://x.example/": { body: `<nav aria-label="Main"><a href="/map/">Map</a></nav>` },
    "https://x.example/resources/": { status: 301, headers: { location: "/canvas/" } },
    "https://x.example/canvas/": { body: "ok" },
    "https://x.example/map/": { body: `<div data-live-map></div>` },
    "https://x.example/directory/": { body: `<input type="search">` },
    "https://x.example/mcp": { status: 405 },
  });
  const obs = await observeSite(contract, site, { fetchImpl, retries: 0 });
  assert.equal(obs.site, "x");
  assert.equal(obs.origin, "https://x.example");
  assert.deepEqual(obs.paths["/resources/"], { status: 301, location: "/canvas/", final: 200 });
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
    "https://x.example/": { body: "" },
    "https://x.example/search/": { status: 302, headers: { location: "https://forms.example/q" } },
  });
  const obs = await observeSite(contract, site, { fetchImpl, retries: 0 });
  assert.deepEqual(obs.paths["/search/"], { status: 302, location: "https://forms.example/q", external: true });
  assert.ok(!fetchImpl.calls.some((c) => c.url.startsWith("https://forms.example")));
});

test("a network failure or a 5xx is CouldNotCheck, never a grade", async () => {
  const down = fakeFetch({ "https://x.example/": new TypeError("fetch failed") });
  await assert.rejects(observeSite(contract, site, { fetchImpl: down, retries: 0 }), CouldNotCheck);
  const broken = fakeFetch({ "https://x.example/": { body: "" }, "https://x.example/map/": { status: 503 } });
  await assert.rejects(observeSite(contract, site, { fetchImpl: broken, retries: 0 }), CouldNotCheck);
});

test("a failed fetch is retried before it gives up", async () => {
  let homeTries = 0;
  const fetchImpl = async (url) => {
    if (url === "https://x.example/" && homeTries++ === 0) throw new TypeError("fetch failed");
    return new Response("", { status: url.endsWith("/") && url !== "https://x.example/" ? 404 : 200 });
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
    return new Response("", { status: url.endsWith("/mcp") ? 405 : 200 });
  };
  const obs = await observeSite(contract, site, { fetchImpl, retries: 0 });
  assert.equal(obs.paths["/mcp"].status, 405);
  assert.doesNotMatch(seen["/mcp"], /text\/html|\*\/\*/);
  assert.match(seen["/mcp"], /application\/json/);
  assert.match(seen["/map/"], /text\/html/);
});
