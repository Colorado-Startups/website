// Light Side vs. Dark Side branding checks and strict legal-page exclusions.
import { describe, expect, it } from "vitest";

import { readDist } from "./pages";

const OPEN_STATE_COMMENT = "<!-- Colorado is the Open State. Choose the Light Side:";
const PLAIN_COLOPHON = "© Colorado Startups, Ltd. · Site art is AI-generated.";
const LIGHT_COLOPHON_SUB = "Choose the Light Side (Open Weight Models & Open Training Data).";

const NON_LEGAL_PAGES = [
  "index.html",
  "connect/index.html",
  "login/index.html",
  "account/index.html",
  "colympus/app/index.html",
  "agents/index.html",
  "startup-credits/index.html",
  "404.html",
] as const;

const LEGAL_PAGES = [
  "privacy/index.html",
  "terms/index.html",
  "code-of-conduct/index.html",
] as const;

describe("Light Side vs. Dark Side branding rollout", () => {
  it.each(NON_LEGAL_PAGES)("%s includes Open State HTML comment and Light Side colophon", (rel) => {
    const html = readDist(rel);
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.head.innerHTML, `${rel} <head>`).toContain(OPEN_STATE_COMMENT);
    expect(doc.querySelector("main")?.innerHTML ?? "", `${rel} <main>`).not.toContain(OPEN_STATE_COMMENT);

    const copyright = (doc.querySelector(".site-footer .copyright")?.textContent ?? "").replace(/\s+/g, " ").trim();
    expect(copyright, `${rel} colophon`).toContain(LIGHT_COLOPHON_SUB);
    expect(copyright, `${rel} AI art notice`).toContain("Site art is AI-generated.");
  });

  it("classifies Zed as Light Side and BoodleBox as Dark Side strictly by openness", () => {
    const connect = new DOMParser().parseFromString(readDist("connect/index.html"), "text/html");
    expect(connect.querySelector('[data-connector-tile="zed"]')?.getAttribute("data-app-group")).toBe("open");
    expect(connect.querySelector('[data-connector-tile="boodlebox"]')?.getAttribute("data-app-group")).toBe("desktop");
  });

  it("carries Light Side vs. Dark Side copy in /llms.txt and /agents/index.md", () => {
    const llms = readDist("llms.txt");
    expect(llms).toContain("Light Side");
    expect(llms).toContain("Dark Side");
    expect(llms).toContain("X-Open-State: light-side");

    const agentsMd = readDist("agents/index.md");
    expect(agentsMd).toContain("Light Side");
    expect(agentsMd).toContain("Dark Side");
  });

  it("keeps /privacy/, /terms/, and /code-of-conduct/ 100% free of Light/Dark Side branding", () => {
    for (const rel of LEGAL_PAGES) {
      const html = readDist(rel);
      expect(html, `${rel} Light Side`).not.toMatch(/light side/i);
      expect(html, `${rel} Dark Side`).not.toMatch(/dark side/i);
      expect(html, `${rel} Open State comment`).not.toContain(OPEN_STATE_COMMENT);
      const doc = new DOMParser().parseFromString(html, "text/html");
      expect(doc.querySelectorAll("[data-mcp-side]"), `${rel} data-mcp-side`).toHaveLength(0);
      const tpl = doc.querySelector<HTMLTemplateElement>("template[data-connect-mcp-template]");
      expect(tpl?.content.querySelectorAll("[data-mcp-side]") ?? [], `${rel} template data-mcp-side`).toHaveLength(0);
      const copyright = (doc.querySelector(".site-footer .copyright")?.textContent ?? "").replace(/\s+/g, " ").trim();
      expect(copyright, `${rel} plain colophon`).toBe(PLAIN_COLOPHON);
    }
  });
});
