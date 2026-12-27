// L2 over the built site (run `npm run build` first): the order of the rooms
// on /leaderboard/ (#239, the redesign of 2026-11-15). The charts come before
// the honorees table, "How the Leaderboard works" folds into a closed
// <details> under the table, and the page closes on a short nominate band in
// the hearth. Nothing on the page ties the Leaderboard to investing
// (decision 17), so the old "Recruit Series B" band is gone.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { readDist, SITE_DIR } from "../pages";

const page = new DOMParser().parseFromString(readDist("leaderboard/index.html"), "text/html");
const main = page.querySelector("main")!;
const sections = [...main.querySelectorAll<HTMLElement>("section.section")];

/** The id each room is labelled by, or "hero" for the unlabelled first room. */
const rooms = sections.map((s) => s.getAttribute("aria-labelledby") ?? "hero");
const ground = (id: string) =>
  [...(sections[rooms.indexOf(id)]?.classList ?? [])].find((c) => c.startsWith("section--")) ?? "";

/** Heading levels that skip a level on the way down, as "h1 > h3". */
function skippedLevels(levels: number[]): string[] {
  const out: string[] = [];
  for (let i = 1; i < levels.length; i += 1) {
    if (levels[i]! > levels[i - 1]! + 1) out.push(`h${levels[i - 1]} > h${levels[i]}`);
  }
  return out;
}

describe("/leaderboard/ room order", () => {
  // L3b put the "Ask your AI" row (A3a) once on the page, before the hearth.
  it("runs hero, charts, honorees, ask your AI, nominate", () => {
    expect(rooms).toEqual(["hero", "glance", "2026-honorees", "ask-ai", "nominate"]);
  });

  it("puts the charts before the honorees table", () => {
    const glance = page.getElementById("glance")!;
    const table = main.querySelector("[data-sortable-table]")!;
    expect(glance.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("alternates lit and band grounds, then closes on the hearth", () => {
    expect(rooms.map(ground)).toEqual([
      "section--lit",
      "section--band",
      "section--lit",
      "section--band",
      "section--hearth",
    ]);
  });

  // A class with no rule would draw nothing; the hearth band lives in global.css.
  it("uses a hearth band that global.css defines", () => {
    const css = readFileSync(path.join(SITE_DIR, "src", "styles", "global.css"), "utf8");
    expect(css).toMatch(/\.section--hearth\s*\{[^}]*background/);
  });

  it("labels each room with a heading inside it, and skips no heading level", () => {
    for (const s of sections.slice(1)) {
      const id = s.getAttribute("aria-labelledby")!;
      const heading = page.getElementById(id);
      expect(heading?.tagName, id).toBe("H2");
      expect(s.contains(heading), id).toBe(true);
    }
    const levels = [...main.querySelectorAll("h1, h2, h3, h4, h5, h6")].map((h) => Number(h.tagName[1]));
    expect(levels[0]).toBe(1);
    expect(skippedLevels(levels)).toEqual([]);
  });

  it("folds the method into a closed details under the table, at the #method anchor", () => {
    const method = page.getElementById("method")!;
    expect(method.tagName).toBe("DETAILS");
    expect(method.hasAttribute("open")).toBe(false);
    expect(method.querySelector("summary")?.textContent?.trim()).toBe("How the Leaderboard works");
    const table = main.querySelector("[data-sortable-table]")!;
    expect(table.compareDocumentPosition(method) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // Decision 17: the Leaderboard is never tied to investing. The method may
  // still say the edition leaves investment firms out, so it is read apart.
  it("says nothing about investing outside the method", () => {
    const rest = main.cloneNode(true) as HTMLElement;
    rest.querySelector("#method")?.remove();
    for (const script of rest.querySelectorAll('script[type="application/json"]')) script.remove();
    expect(rest.textContent ?? "").not.toMatch(/\binvest|\bVC\b|\bventure (?:firm|fund|capital)|\bseries [a-z]\b/i);
  });

  it("self-test: the level check catches a skip and passes a clean outline", () => {
    expect(skippedLevels([1, 2, 3, 2, 3, 2])).toEqual([]);
    expect(skippedLevels([1, 3, 2])).toEqual(["h1 > h3"]);
  });
});

// The "Where they are" map uses Webseidon's real-location SVG poster (7 region
// road loops + geocoded street-address pins) with lazy 3D MapLibre upgrade.
describe("/leaderboard/ Webseidon startup map", () => {
  const figure = page.getElementById("chart-map-title")!.closest("figure")!;
  const root = figure.querySelector<HTMLElement>("[data-map3d-root]")!;
  const poster = figure.querySelector<SVGElement>("svg.ws-poster")!;
  const payload = JSON.parse(root.querySelector("script[data-map3d-payload]")?.textContent ?? "{}") as {
    regions?: unknown[];
    pins?: unknown[];
    cities?: unknown[];
    startupOnly?: boolean;
  };

  it("renders seven Colorado region loops, city hubs, and real geocoded startup pins", () => {
    expect(poster.getAttribute("role")).toBe("img");
    expect(poster.getAttribute("aria-label")).toBeTruthy();
    expect(poster.querySelectorAll("path").length).toBe(7);
    expect(payload.regions?.length).toBe(7);
    expect((payload.pins?.length ?? 0)).toBeGreaterThan(50);
    expect(poster.querySelectorAll("circle").length).toBeGreaterThan(50);
    expect(payload.startupOnly).toBe(true);
  });

  it("exposes KPI pills, placement filters, an open-3D button, and keyboard-accessible tables", () => {
    expect(figure.querySelector("[data-map3d-open]")?.textContent?.trim()).toBe("Open 3D Interactive Map");
    expect(figure.querySelector("[data-map3d-status]")?.getAttribute("aria-live")).toBe("polite");
    expect(figure.querySelectorAll("details tbody tr").length).toBeGreaterThan(0);
    const addrRows = figure.querySelectorAll(".ws-address-list tbody tr");
    expect(addrRows.length).toBe(payload.pins?.length);
    const visible = figure.cloneNode(true) as HTMLElement;
    for (const script of visible.querySelectorAll('script[type="application/json"]')) script.remove();
    expect(visible.textContent).toContain("Mapped Addresses");
    expect(visible.textContent).not.toMatch(/\b(invest|investor|investors|funding|fundraise)\b/i);
    expect((payload.pins ?? []).every((p) => (p as { category?: string }).category === "startups")).toBe(true);
  });
});

// L3b: a Table and Cards switch over the one honorees list (board-view.ts).
// As built, before any script runs, the board is a table, the switch waits
// hidden, and the cards view is the same rows, so there is no second list.
describe("/leaderboard/ Table and Cards switch", () => {
  const board = main.querySelector<HTMLElement>("[data-sortable-table]")!;
  const group = board.querySelector<HTMLElement>("[data-board-view]")!;
  const buttons = [...group.querySelectorAll<HTMLButtonElement>("button[data-view-option]")];

  it("starts the board in the table view", () => {
    expect(board.dataset.view).toBe("table");
  });

  it("is a labelled group of two real buttons, Table pressed and Cards not", () => {
    expect(group.getAttribute("role")).toBe("group");
    expect(group.getAttribute("aria-label")).toBeTruthy();
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(["Table", "Cards"]);
    expect(buttons.map((b) => b.dataset.viewOption)).toEqual(["table", "cards"]);
    for (const b of buttons) expect(b.getAttribute("type")).toBe("button");
    expect(buttons.map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
  });

  it("waits hidden until its script runs, so the table shows as before without JavaScript", () => {
    expect(group.hidden).toBe(true);
  });

  it("sits above the list, with a polite status line of its own", () => {
    const table = board.querySelector("table")!;
    expect(group.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(group.querySelector("[data-view-status]")?.getAttribute("aria-live")).toBe("polite");
  });

  it("keeps one list: one table and one row per company, each with its id", () => {
    expect(main.querySelectorAll("[data-sortable-table]")).toHaveLength(1);
    expect(board.querySelectorAll("table")).toHaveLength(1);
    const rows = [...board.querySelectorAll("tbody tr")];
    expect(rows.length).toBeGreaterThan(0);
    for (const tr of rows) expect(tr.id).toMatch(/^company-/);
  });

  // In the cards view the cells draw as blocks, so the roles keep the table.
  it("gives the table, rows, row headers and cells explicit roles", () => {
    expect(board.querySelector("table")?.getAttribute("role")).toBe("table");
    for (const tr of board.querySelectorAll("tbody tr")) {
      expect(tr.getAttribute("role")).toBe("row");
      expect(tr.querySelector("th")?.getAttribute("role")).toBe("rowheader");
      expect(tr.querySelector("th a")?.textContent?.trim()).toBeTruthy();
      for (const td of tr.querySelectorAll("td")) expect(td.getAttribute("role")).toBe("cell");
    }
  });
});

// A3a on the Leaderboard: the "Ask your AI" row shows once.
describe("/leaderboard/ Ask your AI", () => {
  it("appears once, labelling its own room", () => {
    expect(main.querySelectorAll("[data-ask-ai]")).toHaveLength(1);
    expect(page.getElementById("ask-ai")?.closest("section")?.getAttribute("aria-labelledby")).toBe("ask-ai");
  });
});
