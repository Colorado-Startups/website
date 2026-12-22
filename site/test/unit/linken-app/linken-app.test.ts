// /linken-app/'s store switch and facts (lib/linken-app/linken-app.ts). A
// closed sale shows no store link, while /linken-app/ stays indexable (matching
// /colympus/) per owner decision 2026-12-22. Each store link is a placeholder
// until its listing exists: these tests flag each one, and a live sale with a
// placeholder left stops the build.
import { describe, expect, it } from "vitest";

import { PROJECT_AGENTS } from "../../../src/lib/agents/agents";
import {
  ADVENTURES,
  AI_APPS,
  AI_HOST_GROUPS,
  buyState,
  CHECKOUT,
  CLAUDE_DOWNLOAD,
  COMPARE,
  HOST_ARCHITECTURE,
  INSTALL_STEPS,
  isPlaceholder,
  LINKEN_LINUX_SOURCE,
  LINKEN_REPO,
  LINKEN_SERVER_ID,
  linkenAgent,
  LINUX_INSTALL_STEPS,
  META_DESCRIPTION,
  NEEDS,
  OWN_ACCOUNT,
  PRICING_TIERS,
  SALE,
  SETUP_QUESTS,
  type Store,
  STORE_NOTES,
  storeProblem,
  STORES,
} from "../../../src/lib/linken-app/linken-app";

const LISTED: Record<Store["os"], string> = {
  mac: "https://apps.apple.com/us/app/linken-app/id1234567890?mt=12",
  windows: "https://apps.microsoft.com/detail/9ABCDEFGHJKL",
};
const listed = STORES.map((s) => ({ ...s, url: LISTED[s.os] }));
const PENDING = ["Mac App Store", "Microsoft Store"];
const placeholders = STORES.map((s) => ({ ...s, url: "" }));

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
    const [mac, windows] = listed as [Store, Store];
    for (const [s, url] of [
      [mac, LISTED.windows],
      [mac, "http://apps.apple.com/us/app/linken-app/id1234567890"],
      [mac, "https://apps.apple.com.evil.example/us/app/x/id1"],
      [windows, "https://apps.microsoft.com/detail/9ABCDEFGHJKL?hl=en-us"],
      [windows, "https://apps.microsoft.com/detail/short"],
      [windows, "https://apps.microsoft.com.evil.example/detail/9ABCDEFGHJKL"],
      [windows, "javascript:alert(1)"],
    ] as const) {
      expect(storeProblem({ ...s, url }), url).toContain(`not a ${s.store} listing`);
    }
  });

  it("lists Mac App Store and Microsoft Store at $99.99 with zero Stripe or Flathub", () => {
    expect(STORES.map((s) => [s.os, s.store])).toEqual([
      ["mac", "Mac App Store"],
      ["windows", "Microsoft Store"],
    ]);
    expect(STORES.map((s) => s.how)).toEqual([
      `${SALE.price} unlock inside Colympus on the Mac App Store`,
      `${SALE.price} unlock inside Colympus on the Microsoft Store`,
    ]);
    expect(
      JSON.stringify({ STORES, STORE_NOTES, COMPARE, NEEDS, INSTALL_STEPS, ADVENTURES, SETUP_QUESTS, PRICING_TIERS }),
    ).not.toMatch(/\b(Flathub|Stripe|SFTP|Zelda|Ocarina of Time|Hyrule)\b/i);
  });
});

describe("buyState", () => {
  it("shows no store link while closed, and keeps the page indexable matching /colympus/", () => {
    const s = buyState({ mode: "closed" }, placeholders);
    expect(s.options.map((o) => o.store)).toEqual([null, null]);
    expect(s.noindex).toBe(false);
    expect(s.pending).toBe("Sales open soon");
    expect(s.note).toContain("Verified $0 open-source Linux source is available on GitHub today.");
    expect(s.note).toContain("No packaged Linux installer is offered.");
    expect(s.note).not.toMatch(/latest release|downloads are live/i);
  });

  it("shows both store links when live, and stays indexable", () => {
    const s = buyState({ mode: "live" }, listed);
    expect(s.options.map((o) => o.store?.href)).toEqual([LISTED.mac, LISTED.windows]);
    expect(s.pending).toBeNull();
    expect(s.noindex).toBe(false);
    expect(s.note).toContain("inside Colympus");
  });

  it("stops the build on a wrong store link or a live sale with a placeholder", () => {
    expect(() => buyState({ mode: "closed" }, [{ ...listed[0]!, url: LISTED.windows }])).toThrow(
      /not a Mac App Store listing/,
    );
    expect(() => buyState({ mode: "live" }, placeholders)).toThrow(
      /still a placeholder: Mac App Store, Microsoft Store/,
    );
  });

  it("accepts the committed setting, which stays closed until store URLs publish", () => {
    expect(() => buyState()).not.toThrow();
    expect(CHECKOUT.mode).toBe("closed");
  });

  it("names Merchant of Record refund handling and $0 Linux open source", () => {
    expect(STORE_NOTES[0]).toMatch(/One purchase per store/);
    expect(STORE_NOTES[1]).toMatch(/Merchant of Record/);
    expect(STORE_NOTES[1]).toMatch(/15% store fee/);
    expect(STORE_NOTES[1]).toMatch(/Linux is \$0 open source/);
  });
});

describe("page facts", () => {
  it("keeps META_DESCRIPTION sharp for LinkedIn previews (140 to 155 characters)", () => {
    expect(META_DESCRIPTION.length).toBeGreaterThanOrEqual(140);
    expect(META_DESCRIPTION.length).toBeLessThanOrEqual(155);
    expect(META_DESCRIPTION).toContain("14 desktop AI hosts");
    expect(META_DESCRIPTION).toContain("Nothing posts until you click Publish.");
    expect(META_DESCRIPTION).not.toMatch(/13\+/);
  });

  it("names Linken's own brand entry, with its disclosure", () => {
    const linken = linkenAgent();
    expect(linken).toBe(PROJECT_AGENTS.find((a) => a.repoUrl === LINKEN_REPO));
    expect(linken.disclosure).toMatch(/AI agent/);
  });

  it("lists all 14 verified AI desktop hosts consistently across AI_APPS and AI_HOST_GROUPS", () => {
    expect(AI_APPS).toHaveLength(14);
    expect(AI_HOST_GROUPS.flatMap((g) => g.hosts)).toEqual([...AI_APPS]);
    expect(HOST_ARCHITECTURE.summary).toContain("All 14 verified AI desktop hosts");
    expect(HOST_ARCHITECTURE.summary).toContain("/mcp");
    expect(HOST_ARCHITECTURE.summary).toContain("SKILL.md");
    expect(HOST_ARCHITECTURE.summary).toContain(LINKEN_SERVER_ID);
    expect(HOST_ARCHITECTURE.guardrail).toMatch(/China-hosted platforms are excluded/i);
  });

  it("defines the 3 Adventures, 4-Step Setup Quests, and 3 pricing tiers without 13+ drift", () => {
    expect(ADVENTURES.map((a) => a.name)).toEqual([
      "Adventure 1: Personal Profile",
      "Adventure 2: Company Page",
      "Adventure 3: Group Citadel",
    ]);
    expect(SETUP_QUESTS.map((q) => q.title)).toEqual([
      "14 Verified AI Hosts",
      "GitHub App Vault",
      "Buyer Cloudflare Worker + Auto-Pair",
      "LinkedIn 1-Click PKCE",
    ]);
    expect(SETUP_QUESTS.at(-1)?.summary).toContain("Nothing posts until you click Publish.");
    expect(PRICING_TIERS.map((t) => [t.id, t.price])).toEqual([
      ["single", "$99.99"],
      ["team", "$499.99"],
      ["linux", "$0"],
    ]);
    expect(JSON.stringify({ ADVENTURES, SETUP_QUESTS, PRICING_TIERS, COMPARE, NEEDS, LINUX_INSTALL_STEPS })).not.toMatch(/13\+/);
  });

  it("points Linux source directly to the public GitHub repository at $0", () => {
    expect(LINKEN_LINUX_SOURCE).toBe(LINKEN_REPO);
    expect(LINKEN_LINUX_SOURCE).toBe("https://github.com/Colorado-Startups/linken");
    expect(LINKEN_LINUX_SOURCE).not.toContain("/releases");
    expect(COMPARE.find((r) => r.row === "Price")).toEqual({
      row: "Price",
      app: `${SALE.price} once inside Colympus, or $499.99 Full Team Pack`,
      free: "$0 (Free, Apache-2.0)",
    });
  });

  it("lists what the buyer needs and links only Claude for direct download", () => {
    expect(NEEDS).toHaveLength(4);
    expect(NEEDS.filter((n) => n.href).map((n) => [n.href, n.link])).toEqual([[CLAUDE_DOWNLOAD, "Get Claude"]]);
    for (const n of NEEDS) expect(n.why.length, n.what).toBeGreaterThan(10);
  });

  it("keeps the buyer's data on their own accounts", () => {
    expect(OWN_ACCOUNT.title).toBe("Your data is yours");
    expect(OWN_ACCOUNT.note).toMatch(/GitHub App Vault/);
    expect(OWN_ACCOUNT.note).toMatch(/Colorado Startups never sees them/);
  });

  it("walks through the 4-Step Setup Quest Wizard for store apps and keeps a separate Linux OSS path", () => {
    expect(INSTALL_STEPS).toHaveLength(6);
    expect(INSTALL_STEPS.filter((s) => s.code).map((s) => s.code)).toEqual(["Call linken_status"]);
    expect(LINUX_INSTALL_STEPS).toHaveLength(3);
    expect(LINUX_INSTALL_STEPS[0]!.title).toBe("Build Linux from source with the setup guide");
    expect(LINUX_INSTALL_STEPS[0]!.text).toContain("No packaged Linux installer is offered.");
    expect(LINUX_INSTALL_STEPS[1]!.text).toContain("manual token");
    expect(LINUX_INSTALL_STEPS.at(-1)?.code).toBe("Call linken_status");
    const text = [...INSTALL_STEPS, ...LINUX_INSTALL_STEPS].map((s) => `${s.title} ${s.text}`).join(" ");
    expect(text).not.toMatch(/Terminal|linken-token|admin password|Flathub|Stripe/i);
    expect(text).not.toMatch(/\u2014|\s\u2013\s/);
  });
});
