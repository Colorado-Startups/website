// The "Startup Resources" retitle over the built site (decision 46, as the
// orchestrator ruled on 2026-10-18). The page and the nav use "Startup
// Resources". "Ecosystem Canvas" stays as the name of the dataset, credited
// with Founder Institute, and "Map Room" stays in lore (#141). Run
// `npm run build` first; test:content does.
import { readFileSync } from "node:fs";
import path from "node:path";

import { WAYS_IN } from "@cs/shared";
import { describe, expect, it } from "vitest";

import { readDist, SITE_DIR } from "../pages";

const doc = (html: string) => new DOMParser().parseFromString(html, "text/html");
const canvas = doc(readDist("ecosystem-canvas/index.html"));
const home = doc(readDist("index.html"));
const agentsPage = doc(readDist("agents/index.html"));
const askPage = doc(readDist("ask/index.html"));
const community = doc(readDist("community/index.html"));
const STAGE_IDS = ["idea", "launch", "growth", "support"];
const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("/ecosystem-canvas/ is titled Startup Resources", () => {
  it("in its title, h1 and meta description", () => {
    expect(canvas.title).toBe("Startup Resources | Colorado Startups");
    expect(canvas.querySelector("h1")?.textContent?.trim()).toBe("Startup Resources");
    expect(canvas.querySelector('meta[name="description"]')?.getAttribute("content")).toMatch(/^Startup Resources/);
  });

  // Step F (2026-11-15): the first screen is the search and the chips, so
  // the credit moved to the closing section.
  it("credits the Ecosystem Canvas and Founder Institute in its closing section", () => {
    const closing = canvas.querySelector("section[aria-labelledby='missing-title']")?.textContent ?? "";
    expect(closing).toMatch(/built on the Ecosystem Canvas/);
    expect(closing).toMatch(/created by\s+Founder Institute and Colorado Startups/);
  });

  it("keeps the stage anchors the welcome desk links to (decision 33c)", () => {
    for (const stage of ["idea", "launch", "growth", "support"]) {
      expect(canvas.querySelector(`section#${stage}`), stage).not.toBeNull();
    }
  });
});

describe("the first result follows the filters (#143)", () => {
  // Step L1b (2026-11-16): the filters, the count and the rows share the full
  // list behind "Show all"; the title, one line and the Resourcus disclosure
  // share the first section, before the picks.
  const find = canvas.querySelector<HTMLElement>("[data-canvas-full]")!;
  const top = canvas.querySelector<HTMLElement>("section[aria-labelledby='canvas-title']")!;
  const form = find.querySelector("form[data-canvas-filters]")!;
  const status = find.querySelector("[data-canvas-count]")!;
  const ask = top.querySelector<HTMLDetailsElement>("details[data-canvas-ask]");

  it("keeps the count right under the filters, as a polite live region", () => {
    expect(follows(form, status)).toBe(true);
    expect(status.getAttribute("role")).toBe("status");
    expect(status.getAttribute("aria-live")).toBe("polite");
  });

  it("puts Resourcus behind a closed Ask a question instead disclosure, before the picks", () => {
    expect(ask?.querySelector(":scope > summary")?.textContent?.trim()).toBe("Ask a question instead");
    expect(ask?.hasAttribute("open")).toBe(false);
    expect(follows(ask!, canvas.querySelector("[data-canvas-picks]")!)).toBe(true);
    const panels = [...canvas.querySelectorAll("main [data-resourcus]")];
    expect(panels).toHaveLength(1);
    expect(panels[0].closest("details[data-canvas-ask]")).toBe(ask);
    // The panel keeps its Hero Agent disclosure inside the disclosure widget.
    expect(panels[0].querySelector(".ai-note")?.textContent).toMatch(/Resourcus is a Hero Agent/);
  });

  it("goes straight from the filters to the first stage", () => {
    expect(find.querySelector(".canvas-find")?.nextElementSibling?.id).toBe("idea");
    const first = canvas.querySelector("main [data-resource]")!;
    expect(first.closest("section")?.id).toBe("idea");
  });

  it("ends the list with one Back to filters link that the island reveals", () => {
    const backs = [...canvas.querySelectorAll<HTMLElement>("[data-canvas-back]")];
    expect(backs).toHaveLength(1);
    const [back] = backs;
    const last = canvas.querySelector(`section#${STAGE_IDS.at(-1)}`)!;
    expect(follows(last, back!)).toBe(true);
    expect(back!.parentElement?.lastElementChild).toBe(back);
    expect(back!.hasAttribute("hidden")).toBe(true);
    expect(back!.hasAttribute("data-pagefind-ignore")).toBe(true);
    const link = back!.querySelector("a");
    expect(link?.textContent?.trim()).toBe("Back to filters");
    expect(link?.getAttribute("href")).toBe("#find-title");
    expect(link?.classList.contains("btn--quiet")).toBe(true);
    expect(canvas.getElementById("find-title")?.closest("[data-canvas-full]")).toBe(find);
  });

  it("gives the back link a 44 px tap target through .btn--quiet", () => {
    const styles = (file: string) => readFileSync(path.join(SITE_DIR, "src", "styles", file), "utf8");
    expect(styles("hall.css")).toMatch(/\.btn--quiet\s*\{[^}]*min-height:\s*var\(--size-tap\)/);
    expect(styles("tokens.css")).toMatch(/--size-tap:\s*44px;/);
  });
});

describe("one name, Startup Resources, for the directory (#141)", () => {
  // Resource descriptions say "Listed in the Ecosystem Canvas", crediting the
  // source list each record came from; they are data, not page copy.
  const copy = (root: Element) => {
    const clone = root.cloneNode(true) as Element;
    for (const el of clone.querySelectorAll("[data-resource]")) el.remove();
    return clone.textContent ?? "";
  };

  it("names the Ecosystem Canvas on the directory page only to credit Founder Institute", () => {
    const text = copy(canvas.querySelector("main")!);
    expect(text.match(/Canvas/g)).toHaveLength(1);
    expect(text).toMatch(/built on the Ecosystem Canvas, created by\s+Founder Institute/);
    expect(text).not.toMatch(/Map Room/);
  });

  it("names the home page's directory link Resources, with no second name", () => {
    const link = home.querySelector('a[href="/ecosystem-canvas/"]');
    expect(link?.textContent).toMatch(/Resources/);
    expect(link?.textContent).not.toMatch(/Map Room|Canvas/);
  });

  it("says Startup Resources in the Resourcus panel on both pages that place it", () => {
    for (const page of [askPage, canvas]) {
      const panel = page.querySelector("main [data-resourcus]");
      expect(panel?.textContent).toMatch(/Resourcus searches Startup Resources/);
      expect(panel?.textContent).not.toMatch(/Canvas/);
    }
  });

  it("shows Resourcus on /agents/ with its exact on-site Hero Agent disclosure and Startup Resources links", () => {
    const resourzeus = agentsPage.querySelector("#resourzeus");
    expect(resourzeus?.querySelector("h3")?.textContent?.trim()).toBe("Resourzeus");
    expect(resourzeus?.querySelector("[data-site-links]")?.textContent).toContain("Startup Resources");
    expect(resourzeus?.querySelector("[data-site-links]")?.textContent).toContain("Ask Resourcus AI");
    expect(resourzeus?.querySelector("[data-site-disclosure]")?.textContent).toMatch(/^Resourcus is a Hero Agent run by Colorado Startups/);
    expect(resourzeus?.textContent).not.toMatch(/Canvas/);
  });
});

describe("the welcome desk hands questions to Resourcus in Startup Resources", () => {
  it("names the page by its new title", () => {
    const desk = community.querySelector(".welcome-desk");
    const handoff = [...(desk?.querySelectorAll("a") ?? [])].find((a) => /Ask Resourcus/.test(a.textContent ?? ""));
    expect(handoff?.textContent?.trim()).toBe("Ask Resourcus in Startup Resources");
    expect(handoff?.getAttribute("href")).toBe(WAYS_IN.canvas);
  });
});
