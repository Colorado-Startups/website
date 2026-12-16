// The download page and the signed file link inside workerd (website#181):
// real D1 and R2, Stripe through MSW (stripe-fakes.ts), and the page from
// test/fixtures/assets/download/, which carries the real page's hooks. A
// purchase reaches a file only after a signed webhook and Stripe's own record
// both say it was paid; each link dies after LINK_TTL_S.
import { SELF } from "cloudflare:test";
import { env as workerEnv } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { deliveryFor } from "../../../worker/delivery/catalog";
import { LINK_TTL_S, readLink, signLink } from "../../../worker/delivery/link";
import { DELIVERY_RETENTION_DAYS, purgeDeliveryCheckouts, recordPaid } from "../../../worker/delivery/store";
import { handle as handleFile, makeHandler as makeFileHandler } from "../../../worker/routes/download";
import { handle as handlePage, makeHandler as makePageHandler } from "../../../worker/routes/download-page";
import { server } from "../server";
import { FIXTURE_CATALOG, FIXTURE_PRICE, FIXTURE_ROWS } from "./fixture-catalog";
import { BASE, sessionId, stripeDown, stripeSession } from "./stripe-fakes";

const env: Env = workerEnv;
const RETIRED_LINKEN_PRICE = "price_1Uk5kfJT5I2bDYFtWqSOEL6N";
const fixturePageHandler = makePageHandler(FIXTURE_CATALOG);
const fixtureFileHandler = makeFileHandler(FIXTURE_CATALOG);

let ip = 0;
const headers = () => ({ "CF-Connecting-IP": `198.51.100.${(ip++ % 250) + 1}` });
const page = (id: string) => SELF.fetch(`${BASE}/download/?session_id=${id}`, { headers: headers() });
const fixturePage = (id: string) =>
  fixturePageHandler(new Request(`${BASE}/download/?session_id=${id}`, { headers: headers() }), env);
const fixtureFile = (url: string) => fixtureFileHandler(new Request(url, { headers: headers() }), env);
// workerd has no DOMParser, so the tests read the rewritten HTML as text.
const doc = (res: Response) => res.text();
const bytesText = async (res: Response) => new TextDecoder().decode(await res.arrayBuffer());
const tags = (html: string, attr: string) => [...html.matchAll(new RegExp(`<[a-z]+[^>]*\\b${attr}\\b[^>]*>`, "g"))].map((m) => m[0]);
const attrOf = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? null;
const shown = (html: string) => tags(html, "data-download-state").map((t) => attrOf(t, "data-download-state"));
const nowS = () => Math.floor(Date.now() / 1000);

/** A paid session: the webhook row, and Stripe's record through MSW. */
async function paid(mode: "live" | "test" = "live", opts: Parameters<typeof stripeSession>[1] = {}) {
  const id = sessionId(mode);
  await recordPaid(env.DB, { session: id, livemode: mode === "live", paidAt: nowS() });
  server.use(stripeSession(id, opts));
  return id;
}

beforeAll(async () => {
  for (const r of FIXTURE_ROWS) await env.DOWNLOADS.put(r.key, `fake ${r.os} build`);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /download/ with the empty production catalog", () => {
  it("refuses the retired Linken price and its signed file link through the compiled routes", async () => {
    const id = await paid("live", { prices: [RETIRED_LINKEN_PRICE] });
    const res = await page(id);
    expect(res.status).toBe(403);
    expect(res.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(shown(await doc(res))).toEqual(["refused"]);

    const t = await signLink({ session: id, price: RETIRED_LINKEN_PRICE, os: "linux", exp: nowS() + 60 }, env.DOWNLOAD_LINK_SECRET!);
    const file = await SELF.fetch(`${BASE}/api/download?t=${encodeURIComponent(t)}`, { headers: headers() });
    expect(file.status).toBe(403);
  });

  it("asks for the link from Stripe when there is no session ID, or a malformed one", async () => {
    for (const q of ["", "?session_id=", "?session_id=pi_123", "?session_id=cs_live_<script>"]) {
      const res = await SELF.fetch(`${BASE}/download/${q}`, { headers: headers() });
      expect(res.status, q).toBe(400);
      expect(shown(await doc(res)), q).toEqual(["missing"]);
    }
  });

  it("says pending, without asking Stripe, until a signed webhook has recorded the session", async () => {
    // No MSW handler: a call to Stripe would fail the test (msw.ts guard).
    const res = await page(sessionId());
    expect(res.status).toBe(404);
    expect(shown(await doc(res))).toEqual(["pending"]);
  });

  it("says unavailable when Stripe is down or a secret is missing", async () => {
    const id = sessionId();
    await recordPaid(env.DB, { session: id, livemode: true, paidAt: nowS() });
    server.use(stripeDown());
    const res = await page(id);
    expect(res.status).toBe(503);
    expect(shown(await doc(res))).toEqual(["unavailable"]);

    const request = new Request(`${BASE}/download/?session_id=${id}`);
    const error = vi.spyOn(console, "error");
    const noLinkSecret = await handlePage(request, { ...env, DOWNLOAD_LINK_SECRET: undefined } as Env);
    expect(noLinkSecret.status).toBe(503);
    expect(error).toHaveBeenCalledWith("download: no DOWNLOAD_LINK_SECRET");
    const noKey = await handlePage(request, { ...env, STRIPE_API_KEY: undefined } as Env);
    expect(noKey.status).toBe(503);
    expect(error).toHaveBeenCalledWith("download: no Stripe API key for live mode");
  });

  it("says busy when the rate limit refuses", async () => {
    const limited = { limit: async () => ({ success: false }) };
    const res = await handlePage(new Request(`${BASE}/download/?session_id=${sessionId()}`), { ...env, DOWNLOAD_RATE_LIMIT: limited } as Env);
    expect(res.status).toBe(429);
    expect(shown(await doc(res))).toEqual(["busy"]);
  });
});

describe("GET /download/ with a fictional typed catalog", () => {
  it("shows one link per OS for a paid purchase, and nothing else", async () => {
    const id = await paid();
    const res = await fixturePage(id);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    const d = await doc(res);
    expect(shown(d)).toEqual(["ready"]);
    expect(tags(d, "data-download-state")[0]).not.toMatch(/\bhidden\b/);
    expect(d).toContain("<strong data-download-product>Fixture App</strong>");
    expect(attrOf(tags(d, "data-download-install")[0]!, "href")).toBe("/fixture-app/#install");
    const links = tags(d, "data-download-link");
    expect(links.map((a) => attrOf(a, "data-download-link"))).toEqual(["linux"]);
    expect(tags(d, "data-download-os").map((li) => attrOf(li, "data-download-os"))).toEqual(["linux"]);
    for (const a of links) {
      const t = new URL(attrOf(a, "href")!, BASE).searchParams.get("t")!;
      const claims = await readLink(t, env.DOWNLOAD_LINK_SECRET!);
      expect(claims).toMatchObject({ session: id, price: FIXTURE_PRICE, os: attrOf(a, "data-download-link"), expired: false });
      expect(claims!.exp - nowS()).toBeLessThanOrEqual(LINK_TTL_S);
    }
  });

  it("refuses a session Stripe calls unpaid, incomplete, or in the other mode", async () => {
    for (const opts of [{ paymentStatus: "unpaid" }, { status: "open" }, { livemode: false }]) {
      const res = await fixturePage(await paid("live", opts));
      expect(res.status, JSON.stringify(opts)).toBe(403);
      expect(shown(await doc(res))).toEqual(["refused"]);
    }
  });

  it("refuses a paid session for a price the catalog does not deliver", async () => {
    const res = await fixturePage(await paid("live", { prices: ["price_SomethingElse"] }));
    expect(res.status).toBe(403);
  });

  it("refuses a session Stripe does not know", async () => {
    const id = sessionId();
    await recordPaid(env.DB, { session: id, livemode: true, paidAt: nowS() });
    server.use(stripeSession("cs_live_someoneElse"));
    expect((await fixturePage(id)).status).toBe(403);
  });

  it("drops the analytics beacon, which would report the session ID", async () => {
    const res = await fixturePage(await paid());
    expect(await res.text()).not.toContain("cloudflareinsights");
  });

  it("serves a sandbox purchase with the sandbox key", async () => {
    const d = await doc(await fixturePage(await paid("test")));
    expect(shown(d)).toEqual(["ready"]);
  });

  it("falls back to plain text when the static page cannot be read", async () => {
    const id = await paid();
    const assets = { fetch: async () => new Response("gone", { status: 404 }) };
    const res = await fixturePageHandler(new Request(`${BASE}/download/?session_id=${id}`), { ...env, ASSETS: assets } as unknown as Env);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toMatch(/^text\/plain/);
    expect(await res.text()).toMatch(/^linux: \/api\/download\?t=/m);
  });
});

describe("GET /api/download", () => {
  async function linkFor(os: string, exp = nowS() + LINK_TTL_S, session = sessionId()) {
    const t = await signLink({ session, price: FIXTURE_PRICE, os: os as "linux", exp }, env.DOWNLOAD_LINK_SECRET!);
    return `${BASE}/api/download?t=${encodeURIComponent(t)}`;
  }

  it("streams the purchased file as an attachment, never cached", async () => {
    const res = await fixtureFile(await linkFor("linux"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toBe(`attachment; filename="${deliveryFor(FIXTURE_PRICE, "linux", FIXTURE_ROWS)!.filename}"`);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await bytesText(res)).toBe("fake linux build");
  });

  it("sends an expired link back to the download page, which checks the purchase again", async () => {
    const session = sessionId();
    const res = await SELF.fetch(await linkFor("linux", nowS() - 1, session), { headers: headers(), redirect: "manual" });
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe(`${BASE}/download/?session_id=${session}`);
  });

  it("refuses a link this Worker did not sign, or one changed after signing", async () => {
    const url = await linkFor("linux");
    expect((await fixtureFile(url)).status).toBe(200);
    const good = new URL(url).searchParams.get("t")!;
    const other = FIXTURE_ROWS.find((r) => r.os === "mac")!;
    const mac = await signLink({ session: sessionId(), price: other.price, os: "mac", exp: nowS() + 60 }, env.DOWNLOAD_LINK_SECRET!);
    expect((await fixtureFile(`${BASE}/api/download?t=${encodeURIComponent(mac)}`)).status).toBe(200);
    const swapped = mac.replace(".mac.", ".windows.");
    const changed = good.slice(0, -1) + (good.endsWith("A") ? "Q" : "A");
    for (const t of ["", "abc", swapped, changed]) {
      const res = await fixtureFile(`${BASE}/api/download?t=${encodeURIComponent(t)}`);
      expect(res.status, t).toBe(403);
    }
    const foreign = await signLink({ session: sessionId(), price: FIXTURE_PRICE, os: "linux", exp: nowS() + 60 }, "another-secret");
    expect((await fixtureFile(`${BASE}/api/download?t=${encodeURIComponent(foreign)}`)).status).toBe(403);
  });

  it("answers 404 when the release has not uploaded the file yet", async () => {
    const row = deliveryFor(FIXTURE_PRICE, "linux", FIXTURE_ROWS)!;
    await env.DOWNLOADS.delete(row.key);
    try {
      expect((await fixtureFile(await linkFor("linux"))).status).toBe(404);
    } finally {
      await env.DOWNLOADS.put(row.key, "fake linux build");
    }
  });

  it("answers 503 with no link secret, and 429 when the rate limit refuses", async () => {
    const url = await linkFor("linux");
    expect((await fixtureFileHandler(new Request(url), { ...env, DOWNLOAD_LINK_SECRET: undefined } as Env)).status).toBe(503);
    const limited = { limit: async () => ({ success: false }) };
    expect((await fixtureFileHandler(new Request(url), { ...env, DOWNLOAD_RATE_LIMIT: limited } as Env)).status).toBe(429);
    expect((await handleFile(new Request(url), { ...env, DOWNLOAD_RATE_LIMIT: limited } as Env)).status).toBe(429);
  });
});

describe("the end to end path", () => {
  it("goes from a paid checkout to the file for each OS", async () => {
    const id = await paid();
    const links = tags(await doc(await fixturePage(id)), "data-download-link");
    expect(links).toHaveLength(1);
    for (const a of links) {
      const res = await fixtureFile(new URL(attrOf(a, "href")!, BASE).toString());
      expect(res.status).toBe(200);
      expect(await bytesText(res)).toBe(`fake ${attrOf(a, "data-download-link")} build`);
    }
  });
});

describe("purgeDeliveryCheckouts", () => {
  it("deletes records older than the retention limit and keeps the rest", async () => {
    const old = sessionId();
    const recent = sessionId();
    const now = nowS();
    await recordPaid(env.DB, { session: old, livemode: true, paidAt: now - (DELIVERY_RETENTION_DAYS + 1) * 86_400 });
    await recordPaid(env.DB, { session: recent, livemode: true, paidAt: now - (DELIVERY_RETENTION_DAYS - 1) * 86_400 });
    expect(await purgeDeliveryCheckouts(env.DB, now)).toBeGreaterThanOrEqual(1);
    const left = await env.DB.prepare("SELECT session_id FROM delivery_checkouts WHERE session_id IN (?, ?)").bind(old, recent).all<{ session_id: string }>();
    expect(left.results.map((r) => r.session_id)).toEqual([recent]);
  });
});
