import { describe, expect, it } from "vitest";

import { buyState, CHECKOUT, STORES, WEBSEIDON_DISCLOSURE } from "../../src/lib/webseidon-app/webseidon-app";
import { axeViolations } from "./l9/axe";
import { readDist, sitemapPaths } from "./pages";

const source = readDist("webseidon-app/index.html");
const page = new DOMParser().parseFromString(source, "text/html");
const main = page.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("/webseidon-app/ DOM", () => {
  it("renders title, store-only rows, disclosure, and keeps page out of sitemap while closed", async () => {
    expect(text(main.querySelector("h1"))).toBe("Webseidon App");
    expect(text(main)).toContain("Nothing deploys until you click Approve.");
    expect(text(main.querySelector("[data-disclosure]"))).toBe(WEBSEIDON_DISCLOSURE);
    expect([...main.querySelectorAll<HTMLElement>("[data-stores] > li")].map((r) => r.dataset.os)).toEqual(
      STORES.map((s) => s.os),
    );
    expect(buyState(CHECKOUT).noindex).toBe(true);
    expect(sitemapPaths()).not.toContain("/webseidon-app/");
    expect(await axeViolations(page.documentElement.outerHTML)).toEqual([]);
  });
});
