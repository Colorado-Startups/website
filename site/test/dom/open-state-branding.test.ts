// Light Side vs. Dark Side branding checks and strict legal-page exclusions.
import { describe, expect, it } from "vitest";

import { readDist } from "./pages";

const OPEN_STATE_COMMENT = "<!-- Colorado is the Open State. Colorado Startups open-sources everything we build.";
const PLAIN_COLOPHON = "© Colorado Startups, Ltd. · Site art is AI-generated.";
const LIGHT_COLOPHON_SUB = "Choose the Light Side (Open Weight Models & Open Training Data).";
const DARK_NUDGE = "Using closed models? Well that's your choice, we're here to give you a steady nudge back toward the Light Side.";
const CONNECT_DARK_COPY = "Using closed models? Well that's your choice, but one day we hope you join the Light Side.";

const NON_LEGAL_PAGES = [
  "index.html",
  "connect/index.html",
  "connect/ai-rankings/index.html",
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
    expect(html, `${rel} no Force Alignment`).not.toMatch(/Force Alignment|Force nudges|data-force-alignment/i);
    expect(html, `${rel} no empire`).not.toMatch(/empire's/i);
    expect(html, `${rel} no support Dark Side`).not.toMatch(/(?:still )?supports? (?:the )?Dark Side/i);
  });

  it("uses the canonical Dark Side parent nudge and two-tier headings on Connect surfaces", () => {
    const connect = new DOMParser().parseFromString(readDist("connect/index.html"), "text/html");
    expect(connect.querySelector("#group-open")?.textContent).toContain("Light Side · Open Models & Open Data");
    expect(connect.querySelector("#group-desktop")?.textContent).toContain("Dark Side · Closed Models & Closed Data");
    expect((connect.querySelector(".explorer-group--closed .explorer-group__sub")?.textContent ?? "").replace(/\s+/g, " ").trim()).toBe(CONNECT_DARK_COPY);
    expect(connect.querySelector(".explorer-group--closed .explorer-group__sub")?.textContent ?? "").not.toContain("Alignment follows openness");
    const lightImg = connect.querySelector('img[src="/art/open-state/light-side-128.webp"]');
    const darkImg = connect.querySelector('img[src="/art/open-state/dark-side-128.webp"]');
    expect(lightImg).not.toBeNull();
    expect(darkImg).not.toBeNull();
    expect(lightImg?.getAttribute("alt")).toContain("Ray Sunwalker (Jedidiah Openah)");
    expect(darkImg?.getAttribute("alt")).toContain("Emperor Pimpletine (Darkth Closidius)");
    expect(connect.body.innerHTML).toContain("Ray Sunwalker (Jedidiah Openah)");
    expect(connect.body.innerHTML).not.toMatch(/jedidiah openus/i);

    const home = new DOMParser().parseFromString(readDist("index.html"), "text/html");
    const tpl = home.querySelector<HTMLTemplateElement>("template[data-connect-mcp-template]")!;
    expect((tpl.content.querySelector("[data-dark-side-note]")?.textContent ?? "").replace(/\s+/g, " ").trim()).toBe(DARK_NUDGE);
    expect(tpl.content.querySelector('img[src="/art/open-state/light-side-128.webp"]')?.getAttribute("alt")).toContain("Ray Sunwalker (Jedidiah Openah)");
    expect(tpl.content.querySelector('img[src="/art/open-state/dark-side-128.webp"]')?.getAttribute("alt")).toContain("Emperor Pimpletine (Darkth Closidius)");
  });

  it("classifies Zed as Light Side and ChatGPT/Grok as Dark Side strictly by openness", () => {
    const connect = new DOMParser().parseFromString(readDist("connect/index.html"), "text/html");
    expect(connect.querySelector('[data-connector-tile="zed"]')?.getAttribute("data-app-group")).toBe("open");
    expect(connect.querySelector('[data-connector-tile="openai"]')?.getAttribute("data-app-group")).toBe("desktop");
    expect(connect.querySelector('[data-connector-tile="grok-chat"]')?.getAttribute("data-app-group")).toBe("desktop");
    expect(connect.querySelector('[data-connector-tile="boodlebox"]')).toBeNull();
  });

  it("carries Light Side vs. Dark Side copy in /llms.txt, /llms-full.txt, and /agents/index.md", () => {
    const llms = readDist("llms.txt");
    expect(llms).toContain("Colorado is the Open State. Colorado Startups open-sources everything we build.");
    expect(llms).toContain("Light Side");
    expect(llms).toContain("Dark Side");
    expect(llms).toContain(DARK_NUDGE);
    expect(llms).not.toMatch(/(?:still )?supports? (?:the )?Dark Side|supports? both/i);
    expect(llms).toContain("X-Open-State: light-side");

    const llmsFull = readDist("llms-full.txt");
    expect(llmsFull).toContain("Colorado is the Open State. Colorado Startups open-sources everything we build.");
    expect(llmsFull).toContain("Light Side");
    expect(llmsFull).toContain("Dark Side");
    expect(llmsFull).toContain(DARK_NUDGE);
    expect(llmsFull).not.toMatch(/(?:still )?supports? (?:the )?Dark Side|supports? both/i);

    const agentsMd = readDist("agents/index.md");
    expect(agentsMd).toContain("Light Side");
    expect(agentsMd).toContain("Dark Side");
    expect(agentsMd).toContain(DARK_NUDGE);
  });

  it("keeps /privacy/, /terms/, and /code-of-conduct/ 100% free of Light/Dark Side branding", () => {
    for (const rel of LEGAL_PAGES) {
      const html = readDist(rel);
      expect(html, `${rel} Light Side`).not.toMatch(/light side/i);
      expect(html, `${rel} Dark Side`).not.toMatch(/dark side/i);
      expect(html, `${rel} open-state art`).not.toContain("/art/open-state/");
      expect(html, `${rel} Rayla`).not.toMatch(/rayla/i);
      expect(html, `${rel} Lord Silos`).not.toMatch(/lord silos/i);
      expect(html, `${rel} Ray Sunwalker`).not.toMatch(/ray sunwalker/i);
      expect(html, `${rel} Jedidiah Openah`).not.toMatch(/jedidiah openah/i);
      expect(html, `${rel} Jedidiah Openus`).not.toMatch(/jedidiah openus/i);
      expect(html, `${rel} Emperor Pimpletine`).not.toMatch(/emperor pimpletine/i);
      expect(html, `${rel} Darkth Closidius`).not.toMatch(/darkth closidius/i);
      expect(html, `${rel} duel arena`).not.toContain("data-duel-arena");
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
