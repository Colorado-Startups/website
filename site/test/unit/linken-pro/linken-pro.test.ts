// /linken-pro/'s checkout switch (lib/linken-pro/linken-pro.ts). A closed
// sale shows no link and stays out of search. A test link must be a Stripe
// test-mode link and a live link must not be, so neither can pass for the
// other. test/dom/linken-pro.test.ts checks the built page.
import { describe, expect, it } from "vitest";

import { PROJECT_AGENTS } from "../../../src/lib/agents/agents";
import {
  buyState,
  CHECKOUT,
  checkoutProblem,
  COMPARE,
  INSTALL_STEPS,
  LINKEN_REPO,
  linkenAgent,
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

  it("compares the same seven rows the brief does, ending with the price", () => {
    expect(COMPARE.map((r) => r.row)).toEqual(["Install", "Node.js", "Claude setup", "LinkedIn setup", "Remove", "Updates", "Price"]);
    expect(COMPARE.at(-1)).toEqual({ row: "Price", pro: `${SALE.price} once`, free: "Free" });
  });

  it("ends the install with the admin password, the token dialog, a Claude restart and linken_status", () => {
    const titles = INSTALL_STEPS.map((s) => s.title);
    expect(titles).toEqual([
      "Download",
      "Open it",
      "Type your password",
      "Make your LinkedIn app",
      "Save your token",
      "Restart Claude",
      "Check it",
    ]);
    expect(INSTALL_STEPS.find((s) => s.title === "Save your token")?.code).toBe("linken-token");
    expect(INSTALL_STEPS.at(-1)?.code).toBe("Call linken_status");
  });
});
