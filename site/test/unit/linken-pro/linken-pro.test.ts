// /linken-pro/'s checkout switch and facts (lib/linken-pro/linken-pro.ts). A
// closed sale shows no link and stays out of search. A test link must be a
// Stripe test-mode link and a live link must not be, so neither can pass for
// the other. The facts follow linken-pro docs/brief.md: the desktop app on
// Mac, Windows and Linux, and the three AI apps the owner chose on
// 2026-12-07. test/dom/linken-pro.test.ts checks the built page.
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
  LINKEN_REPO,
  linkenAgent,
  NEEDS,
  RELAY_NOTE,
  SALE,
} from "../../../src/lib/linken-pro/linken-pro";

const TEST_LINK = "https://buy.stripe.com/test_00g5kE0aB1cD";
const LIVE_LINK = "https://buy.stripe.com/00g5kE0aB1cD";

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

describe("buyState", () => {
  it("shows no checkout link while closed, and keeps the page out of search", () => {
    const s = buyState({ mode: "closed", url: "" });
    expect(s.href).toBeNull();
    expect(s.noindex).toBe(true);
    expect(s.label).toBe("Sales open soon");
  });

  it("says a test checkout charges no card, and keeps the page out of search", () => {
    const s = buyState({ mode: "test", url: TEST_LINK });
    expect(s.href).toBe(TEST_LINK);
    expect(s.noindex).toBe(true);
    expect(s.note).toMatch(/No card is charged/);
  });

  it("puts the price on the live button and lets search in", () => {
    const s = buyState({ mode: "live", url: LIVE_LINK });
    expect(s.href).toBe(LIVE_LINK);
    expect(s.noindex).toBe(false);
    expect(s.label).toBe(`Buy Linken Pro, ${SALE.price}`);
  });

  it("stops the build on a wrong setting", () => {
    expect(() => buyState({ mode: "live", url: TEST_LINK })).toThrow(/linken-pro/);
  });

  it("accepts the committed setting, which is not live until the owner says so", () => {
    expect(checkoutProblem(CHECKOUT)).toBeNull();
    expect(CHECKOUT.mode).not.toBe("live");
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
    expect(COMPARE.map((r) => r.row)).toEqual(["Computers", "Install", "Node.js", "AI apps", "LinkedIn setup", "Updates", "Price"]);
    expect(COMPARE[0]).toEqual({ row: "Computers", pro: "Mac, Windows and Linux", free: "Mac only" });
    const apps = COMPARE.find((r) => r.row === "AI apps")!.pro;
    for (const app of AI_APPS) expect(apps).toContain(app);
    expect(COMPARE.at(-1)).toEqual({ row: "Price", pro: `${SALE.price} once`, free: "Free" });
  });

  it("lists what the buyer needs: a LinkedIn Page, then one AI app each", () => {
    expect(NEEDS).toHaveLength(4);
    expect(NEEDS[0]!.what).toMatch(/LinkedIn Page/);
    expect(NEEDS.slice(1).map((n) => AI_APPS.find((a) => n.what.includes(a)))).toEqual([...AI_APPS]);
    for (const n of NEEDS) expect(n.why.length, n.what).toBeGreaterThan(10);
  });

  it("links a need only to Claude, the one app the site may offer", () => {
    expect(NEEDS.filter((n) => n.href).map((n) => [n.href, n.link])).toEqual([[CLAUDE_DOWNLOAD, "Get Claude"]]);
  });

  it("keeps the secure link on the buyer's own account", () => {
    expect(RELAY_NOTE).toMatch(/Cloudflare account of your own/);
    expect(RELAY_NOTE).toMatch(/token and your Publish click stay on your computer/);
  });

  it("installs like an app: download, open, connect, then linken_status", () => {
    const titles = INSTALL_STEPS.map((s) => s.title);
    expect(titles).toEqual(["Download", "Open it", "Make your LinkedIn app", "Save your token", "Connect your AI app", "Check it"]);
    expect(INSTALL_STEPS[0]!.text).toMatch(/Mac, Windows or Linux/);
    expect(INSTALL_STEPS.filter((s) => s.code).map((s) => s.code)).toEqual(["Call linken_status"]);
    const text = INSTALL_STEPS.map((s) => s.text).join(" ");
    expect(text).not.toMatch(/Terminal|linken-token|admin password/i);
  });
});
