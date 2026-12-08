// /linken-app/'s checkout switch and facts (lib/linken-app/linken-app.ts). A
// closed sale shows no link and stays out of search. A test link must be a
// Stripe test-mode link and a live link must not be, so neither can pass for
// the other. Each store link is a placeholder until its listing exists: these
// tests flag each one, and a live sale with a placeholder left stops the
// build. The facts follow linken-pro docs/brief.md: the desktop app on Mac,
// Windows and Linux, sold in the Mac App Store, the Microsoft Store and
// through Stripe for Linux, and the three AI apps the owner chose on
// 2026-12-07. test/dom/linken-app.test.ts checks the built page.
import { describe, expect, it } from "vitest";

import { PROJECT_AGENTS } from "../../../src/lib/agents/agents";
import {
  AI_APPS,
  buyState,
  CHECKOUT,
  CLAUDE_DOWNLOAD,
  checkoutProblem,
  COMPARE,
  INSTALL_STEPS,
  isPlaceholder,
  LINKEN_REPO,
  linkenAgent,
  NEEDS,
  OWN_ACCOUNT,
  SALE,
  type Store,
  STORE_NOTES,
  storeProblem,
  STORES,
} from "../../../src/lib/linken-app/linken-app";

const TEST_LINK = "https://buy.stripe.com/test_00g5kE0aB1cD";
const LIVE_LINK = "https://buy.stripe.com/00g5kE0aB1cD";

/** Made-up listings in each store's shape, for a live sale. */
const LISTED: Record<Store["os"], string> = {
  mac: "https://apps.apple.com/us/app/linken-app/id1234567890?mt=12",
  windows: "https://apps.microsoft.com/detail/9ABCDEFGHJKL",
  linux: "https://flathub.org/apps/org.example.LinkenApp",
};
const listed = STORES.map((s) => ({ ...s, url: LISTED[s.os] }));

/**
 * The store listings not yet published (linken-pro docs/brief.md, "Owner's
 * queue"). Take a store off this list in the change that adds its link.
 */
const PENDING = ["Mac App Store", "Microsoft Store", "Flathub"];
const placeholders = STORES.map((s) => ({ ...s, url: "" }));

describe("checkoutProblem", () => {
  it("passes a closed sale with no link, a test link in test mode and a live link in live mode", () => {
    expect(checkoutProblem({ mode: "closed", url: "" })).toBeNull();
    expect(checkoutProblem({ mode: "test", url: TEST_LINK })).toBeNull();
    expect(checkoutProblem({ mode: "live", url: LIVE_LINK })).toBeNull();
  });

  it("refuses a link on a closed sale", () => {
    expect(checkoutProblem({ mode: "closed", url: TEST_LINK })).toMatch(/no link/);
  });

  it("refuses a live link in test mode and a test link in live mode", () => {
    expect(checkoutProblem({ mode: "test", url: LIVE_LINK })).toMatch(/test-mode link/);
    expect(checkoutProblem({ mode: "live", url: TEST_LINK })).toMatch(/cannot use a test-mode link/);
  });

  it("refuses anything but an https Stripe Payment Link", () => {
    for (const url of [
      "",
      "http://buy.stripe.com/test_abc",
      "https://buy.stripe.com.evil.example/test_abc",
      "https://checkout.stripe.com/c/pay/cs_test_abc",
      "https://buy.stripe.com/test_abc?prefilled_email=x",
      "javascript:alert(1)",
    ]) {
      expect(checkoutProblem({ mode: "test", url }), url).toMatch(/buy\.stripe\.com/);
    }
  });
});

describe("store links", () => {
  it("flags each store link that is still a placeholder; a live sale may keep none", () => {
    const pending = STORES.filter(isPlaceholder).map((s) => s.store);
    expect(pending, "store links still placeholders").toEqual(CHECKOUT.mode === "live" ? [] : PENDING);
    for (const s of STORES) expect(storeProblem(s), s.store).toBeNull();
  });

  it("passes a listing in each store's own shape", () => {
    for (const s of listed) expect(storeProblem(s), s.url).toBeNull();
    expect(storeProblem({ ...listed[0]!, url: "https://apps.apple.com/app/id1234567890" })).toBeNull();
  });

  it("refuses a link from another store, another host or with a query", () => {
    const [mac, windows, linux] = listed as [Store, Store, Store];
    for (const [s, url] of [
      [mac, LISTED.windows],
      [mac, "http://apps.apple.com/us/app/linken-app/id1234567890"],
      [mac, "https://apps.apple.com.evil.example/us/app/x/id1"],
      [windows, "https://apps.microsoft.com/detail/9ABCDEFGHJKL?hl=en-us"],
      [windows, "https://apps.microsoft.com/detail/short"],
      [windows, "https://apps.microsoft.com.evil.example/detail/9ABCDEFGHJKL"],
      [linux, "https://flathub.org/apps/LinkenApp"],
      [linux, "https://flathub.org.evil.example/apps/org.example.LinkenApp"],
      [linux, "https://flathub.org/apps/org.example.LinkenApp?x=1"],
      [linux, "https://flathub.org/apps/org.example.LinkenApp/x"],
      [linux, "javascript:alert(1)"],
    ] as const) {
      expect(storeProblem({ ...s, url }), url).toContain(`not a ${s.store} listing`);
    }
  });

  it("names Mac, Windows and Linux in order: two app stores, then Flathub with a Stripe unlock", () => {
    expect(STORES.map((s) => [s.os, s.store])).toEqual([
      ["mac", "Mac App Store"],
      ["windows", "Microsoft Store"],
      ["linux", "Flathub"],
    ]);
    expect(STORES.map((s) => s.how)).toEqual([
      `${SALE.price} in the Mac App Store`,
      `${SALE.price} in the Microsoft Store`,
      `Free on Flathub, then unlocked by a ${SALE.price} purchase through Stripe`,
    ]);
  });
});

describe("buyState", () => {
  it("shows no store or checkout link while closed, and keeps the page out of search", () => {
    const s = buyState({ mode: "closed", url: "" }, placeholders);
    expect(s.options.map((o) => [o.store, o.checkout])).toEqual([
      [null, null],
      [null, null],
      [null, null],
    ]);
    expect(s.noindex).toBe(true);
    expect(s.pending).toBe("Sales open soon");
  });

  it("shows only the Linux test checkout in test mode, charges no card, and keeps the page out of search", () => {
    const s = buyState({ mode: "test", url: TEST_LINK }, placeholders);
    expect(s.options.map((o) => o.store)).toEqual([null, null, null]);
    expect(s.options.map((o) => o.checkout?.href ?? null)).toEqual([null, null, TEST_LINK]);
    expect(s.noindex).toBe(true);
    expect(s.note).toMatch(/No card is charged/);
  });

  it("shows every store and the Linux price when live, and lets search in", () => {
    const s = buyState({ mode: "live", url: LIVE_LINK }, listed);
    expect(s.options.map((o) => o.store?.href)).toEqual([LISTED.mac, LISTED.windows, LISTED.linux]);
    expect(s.options.map((o) => o.checkout?.label ?? null)).toEqual([null, null, `Buy for Linux, ${SALE.price}`]);
    expect(s.pending).toBeNull();
    expect(s.noindex).toBe(false);
  });

  it("stops the build on a wrong checkout, a wrong store link, or a live sale with a placeholder", () => {
    expect(() => buyState({ mode: "live", url: TEST_LINK }, listed)).toThrow(/linken-app/);
    expect(() => buyState({ mode: "closed", url: "" }, [{ ...listed[0]!, url: LISTED.linux }])).toThrow(/not a Mac App Store listing/);
    expect(() => buyState({ mode: "live", url: LIVE_LINK }, placeholders)).toThrow(
      /still a placeholder: Mac App Store, Microsoft Store, Flathub/,
    );
  });

  it("accepts the committed setting, which is not live until the owner says so", () => {
    expect(() => buyState()).not.toThrow();
    expect(CHECKOUT.mode).not.toBe("live");
  });

  it("says one purchase per store, and that Stripe refunds the Linux purchase", () => {
    expect(STORE_NOTES[0]).toMatch(/One purchase per store/);
    expect(STORE_NOTES[1]).toContain(`${SALE.refundDays} days on the Linux purchase through Stripe`);
    expect(STORE_NOTES[1]).toMatch(/Apple and Microsoft handle refunds/);
  });
});

describe("page facts", () => {
  it("names Linken's own brand entry, with its disclosure", () => {
    const linken = linkenAgent();
    expect(linken).toBe(PROJECT_AGENTS.find((a) => a.repoUrl === LINKEN_REPO));
    expect(linken.disclosure).toMatch(/AI agent/);
  });

  it("names the three AI apps the owner chose, Claude first", () => {
    expect(AI_APPS).toEqual(["Claude Desktop", "Microsoft 365 Copilot", "Gemini"]);
  });

  it("compares the desktop app with free Linken, from computers to price", () => {
    expect(COMPARE.map((r) => r.row)).toEqual([
      "Computers",
      "Install",
      "Node.js",
      "Where it runs",
      "AI apps",
      "LinkedIn setup",
      "Updates",
      "Price",
    ]);
    expect(COMPARE.find((r) => r.row === "Where it runs")!.app).toMatch(/Cloudflare account/);
    expect(COMPARE[0]).toEqual({ row: "Computers", app: "Mac, Windows and Linux", free: "Mac only" });
    const apps = COMPARE.find((r) => r.row === "AI apps")!.app;
    for (const app of AI_APPS) expect(apps).toContain(app);
    expect(COMPARE.at(-1)).toEqual({ row: "Price", app: `${SALE.price} once`, free: "Free" });
  });

  it("lists what the buyer needs: a LinkedIn Page, a free Cloudflare account, then one AI app each", () => {
    expect(NEEDS).toHaveLength(5);
    expect(NEEDS[0]!.what).toMatch(/LinkedIn Page/);
    expect(NEEDS[1]).toEqual({ what: "A free Cloudflare account", why: "Your own Linken server runs there" });
    expect(NEEDS.slice(2).map((n) => AI_APPS.find((a) => n.what.includes(a)))).toEqual([...AI_APPS]);
    expect(NEEDS[2]!.what).toMatch(/any plan\. The free plan allows one custom connector/);
    for (const n of NEEDS) expect(n.why.length, n.what).toBeGreaterThan(10);
  });

  it("links a need only to Claude, the one app the site may offer", () => {
    expect(NEEDS.filter((n) => n.href).map((n) => [n.href, n.link])).toEqual([[CLAUDE_DOWNLOAD, "Get Claude"]]);
  });

  it("keeps the buyer's data on their own account, and only the purchase with us", () => {
    expect(OWN_ACCOUNT.title).toBe("Your data is yours");
    expect(OWN_ACCOUNT.note).toMatch(/your own Cloudflare account/);
    expect(OWN_ACCOUNT.note).toMatch(/Colorado Startups never sees them/);
    expect(OWN_ACCOUNT.note).toMatch(/We keep only the record that you bought Linken App/);
  });

  it("installs like a store app: get it, open it, set up the server, connect, then linken_status", () => {
    const titles = INSTALL_STEPS.map((s) => s.title);
    expect(titles).toEqual([
      "Get the app",
      "Open it",
      "Set up your server",
      "Make your LinkedIn app",
      "Save your token",
      "Connect your AI app",
      "Check it",
    ]);
    for (const s of STORES) expect(INSTALL_STEPS[0]!.text).toContain(s.store);
    expect(INSTALL_STEPS.find((s) => s.title === "Save your token")!.text).toMatch(/Cloudflare account, never with us/);
    expect(INSTALL_STEPS.filter((s) => s.code).map((s) => s.code)).toEqual(["Call linken_status"]);
    const text = INSTALL_STEPS.map((s) => s.text).join(" ");
    expect(text).not.toMatch(/Terminal|linken-token|admin password/i);
  });
});
