// The "Ask your AI" row over the built site (run `npm run build` first;
// test:content does). It is AI-agnostic (no single-client launch link): Copy
// prompt is paired with Connect your AI (/connect/) outside compact mode, and
// kept out of the Search dialog <template>.
import { describe, expect, it } from "vitest";

import { contentPages } from "../pages";

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

/** Every row on a page, including any copy inside a <template>. */
function rows(doc: Document): HTMLElement[] {
  const inTemplates = [...doc.querySelectorAll("template")].flatMap((t) => [
    ...(t as HTMLTemplateElement).content.querySelectorAll<HTMLElement>("[data-ask-ai]"),
  ]);
  return [...doc.querySelectorAll<HTMLElement>("[data-ask-ai]"), ...inTemplates];
}

const actions = (row: HTMLElement) =>
  [...row.querySelectorAll<HTMLElement>(".btn-row > button, .btn-row > a")].map((a) => a.textContent?.trim());

describe("the Ask-your-AI row on the built pages", () => {
  const pages = contentPages().map((p) => ({ route: p.route, html: p.html, doc: parse(p.html) }));
  const carrying = pages.filter((p) => rows(p.doc).length > 0);

  it("is on the pages that carry it and not inside the Search dialog template", () => {
    const inMain = carrying.filter((p) => p.doc.querySelector("main [data-ask-ai]")).map((p) => p.route);
    for (const route of ["/ecosystem-canvas/", "/leaderboard/", "/event-calendar/", "/connect/"]) {
      expect(inMain).toContain(route);
    }
    expect(inMain.some((r) => r.startsWith("/guides/"))).toBe(true);
    expect(inMain.some((r) => r.startsWith("/regions/"))).toBe(true);
    for (const p of pages) {
      const dialogTemplates = [...p.doc.querySelectorAll("template[data-ask-template]")];
      for (const tpl of dialogTemplates) {
        expect((tpl as HTMLTemplateElement).content.querySelectorAll("[data-ask-ai]"), p.route).toHaveLength(0);
      }
    }
  });

  it("shows Copy prompt and Connect your AI on standard rows, and Copy prompt only in compact mode", () => {
    for (const p of carrying) {
      for (const row of rows(p.doc)) {
        const expected = row.classList.contains("ask-ai--compact") ? ["Copy prompt"] : ["Copy prompt", "Connect your AI"];
        expect(actions(row), p.route).toEqual(expected);
      }
    }
  });

  it("links only to /connect/ on non-compact rows, with no claude.ai/new or chatgpt.com links", () => {
    for (const p of carrying) {
      expect(p.html, p.route).not.toMatch(/claude\.ai\/new|chatgpt\.com/iu);
      for (const row of rows(p.doc)) {
        const links = [...row.querySelectorAll("a")].map((a) => a.getAttribute("href") ?? "");
        if (row.classList.contains("ask-ai--compact")) {
          expect(links, p.route).toEqual([]);
        } else {
          expect(links, p.route).toEqual(["/connect/"]);
        }
      }
    }
  });

  it("tells visitors to paste the copied prompt into any MCP-compatible or connected AI app", () => {
    for (const p of carrying) {
      for (const row of rows(p.doc)) {
        const text = row.textContent ?? "";
        expect(text, p.route).toMatch(/MCP AI app|MCP-compatible AI app/u);
        expect(text, p.route).not.toMatch(/Open in Claude|chatgpt/iu);
      }
    }
  });
});
