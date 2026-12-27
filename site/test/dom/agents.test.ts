// Redesigned /agents/ over the built site (run `npm run build` first; test:content does):
//   - Hero leads with an informational SVG architecture diagram (no first-picture exemption)
//   - #in-your-ai-tool: 10 interactive 3D Hero Agents with exact brand.json disclosures,
//     GLBs in dist/, defer3D on cards 2..9, <dialog closedby="any">, search/track/goal
//     filters, per-card setup tabs, and 4 Team Combos
//   - #mcp-servers: all-in-one /mcp banner + 5 primary topic cards + 4 legacy aliases
//     inside a collapsible <details>, synced with worker/mcp/server-cards.ts
//   - #on-this-site: 3 site keepers with exact dwarves.yaml disclosures & lazy thumbnails
//   - Zero duplicate IDs, <= 75 KB gz up-front JS (no static three), zero axe violations.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { SERVER_CARD_TARGETS } from "../../worker/mcp/server-cards";
import { HERO_AGENT_CARDS, TEAMMATE_TRACKS } from "../../src/lib/agents/agents-view";
import { disclosureProblems, SHOWN_CHARACTERS, SOURCE_CHARACTERS, SOURCE_KEEPERS } from "../agents-source";
import { axeViolations } from "./l9/axe";
import { DIST_DIR, readDist, SITE_DIR, sitemapPaths } from "./pages";

const doc = (rel: string) => new DOMParser().parseFromString(readDist(rel), "text/html");
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

// Hosts an install link may name besides the project's own repo.
const AI_HOSTS = new Set(["claude.ai", "claude.com", "www.claude.com", "code.claude.com", "opencode.ai", "hermes-agent.org"]);
const ALLOWED_INSTALL_APPS = new Set([
  "Hermes",
  "OpenCode",
  "Goose",
  "OpenHands",
  "Zed",
  "Open-weight models on Cloudflare",
  "Claude Code",
  "Claude Desktop",
  "claude.ai",
  "Devin Desktop",
  "Antigravity",
]);
const THUMB_MAX = 128;
const UP_FRONT_JS_BUDGET = 75 * 1024;
const BRAND_SIZES = JSON.parse(readFileSync(path.join(SITE_DIR, "public/art/brand/sizes.json"), "utf8")) as Record<
  string,
  { width: number; widths: number[] }
>;

const STATIC_IMPORT = /\b(?:import|export)\s*(?:[^"'()]*?\bfrom\s*)?["']((?:\.{1,2}\/|\/)[^"']+\.m?js)["']/g;
const DYNAMIC_IMPORT = /\bimport\(\s*[`"']((?:\.{1,2}\/|\/)[^`"']+\.m?js)[`"']\s*\)/g;

function resolveLocal(from: string, spec: string): string {
  return spec.startsWith("/") ? path.join(DIST_DIR, spec.replace(/^\//, "")) : path.resolve(path.dirname(from), spec);
}

function collectJs(documentNode: Document): { upFront: Set<string>; lazy: Set<string> } {
  const upFront = new Set<string>();
  const lazy = new Set<string>();
  const queue: string[] = [];
  for (const s of documentNode.querySelectorAll("script")) {
    const src = s.getAttribute("src");
    if (src?.startsWith("/")) queue.push(path.join(DIST_DIR, src.replace(/^\//, "")));
    else if (!src) {
      for (const m of (s.textContent ?? "").matchAll(STATIC_IMPORT)) {
        queue.push(resolveLocal(path.join(DIST_DIR, "x.js"), m[1]!));
      }
    }
  }
  while (queue.length) {
    const file = queue.pop()!;
    if (upFront.has(file) || !existsSync(file)) continue;
    upFront.add(file);
    const srcText = readFileSync(file, "utf8");
    for (const m of srcText.matchAll(STATIC_IMPORT)) queue.push(resolveLocal(file, m[1]!));
    for (const m of srcText.matchAll(DYNAMIC_IMPORT)) lazy.add(resolveLocal(file, m[1]!));
  }
  for (const f of upFront) lazy.delete(f);
  return { upFront, lazy };
}

const gz = (files: Iterable<string>) =>
  [...files].filter(existsSync).reduce((sum, f) => sum + gzipSync(readFileSync(f)).length, 0);

const rawHtml = readDist("agents/index.html");
const page = doc("agents/index.html");
const main = page.querySelector("main")!;
const cards = [...main.querySelectorAll<HTMLElement>("[data-agent]")];
const inGroup = (group: "site" | "project") => [...main.querySelectorAll<HTMLElement>(`[data-group="${group}"] [data-agent]`)];
const shown = (els: HTMLElement[]) =>
  els.map((c) => ({ name: text(c.querySelector(".hall-card__title")), disclosure: c.querySelector("[data-disclosure]")?.textContent ?? null }));

describe("/agents/", () => {
  it("is titled Hero Agents and leads with an informational SVG architecture diagram", () => {
    expect(text(main.querySelector("h1"))).toBe("Hero Agents");
    const first = main.querySelector("img, video, canvas, svg[role='img'], [role='img']");
    expect(first?.tagName.toLowerCase()).toBe("svg");
    expect(first?.getAttribute("role")).toBe("img");
    expect(first?.getAttribute("aria-label")).toContain("10 open-source");
  });

  it("shows 13 Hero Agents across Open-source Hero Agents, Live MCP servers, and On this site", () => {
    const groups = [...main.querySelectorAll("section[id]")].map((s) => [s.id, text(s.querySelector("h2"))]);
    expect(groups).toEqual([
      ["in-your-ai-tool", "Open-source Hero Agents"],
      ["mcp-servers", "Live open-data MCP servers"],
      ["on-this-site", "On this site"],
    ]);
    expect(cards).toHaveLength(13);
    expect(inGroup("project").map((c) => c.dataset.agent)).toEqual(HERO_AGENT_CARDS.map((c) => c.id));
    expect(inGroup("site").map((c) => c.dataset.agent)).toEqual(SOURCE_KEEPERS.map((k) => k.id));
  });

  it("has zero duplicate DOM IDs", () => {
    const seen = new Set<string>();
    const dupes: string[] = [];
    for (const el of page.querySelectorAll("[id]")) {
      const id = el.getAttribute("id")!;
      if (seen.has(id)) dupes.push(id);
      seen.add(id);
    }
    expect(dupes).toEqual([]);
  });

  it("carries each keeper's and project's disclosure word for word and keeps it visible", () => {
    expect(disclosureProblems(shown(inGroup("site")), SOURCE_KEEPERS)).toEqual([]);
    expect(disclosureProblems(shown(inGroup("project")), SHOWN_CHARACTERS)).toEqual([]);
    for (const card of cards) {
      const line = card.querySelector("[data-disclosure]");
      expect(line, card.dataset.agent).not.toBeNull();
      expect(line!.closest("[hidden], [aria-hidden='true'], .visually-hidden, details"), card.dataset.agent).toBeNull();
      expect(card.querySelectorAll("[data-disclosure]"), card.dataset.agent).toHaveLength(1);
    }
  });

  it("renders interactive 3D roster controls, valid GLBs, defer3D on cards 2..9, and parchment dialogs", () => {
    const explorer = main.querySelector("[data-agents-explorer]")!;
    expect(explorer.querySelector("input[data-agents-search]")).not.toBeNull();
    const trackPills = [...explorer.querySelectorAll<HTMLButtonElement>("button[data-agents-track]")];
    expect(trackPills.map((b) => b.dataset.agentsTrack)).toEqual(TEAMMATE_TRACKS.map((t) => t.id));
    expect(explorer.querySelectorAll("button[data-agent-goal]")).toHaveLength(5);
    expect(explorer.querySelector("button[data-agents-motion-toggle]")).not.toBeNull();
    expect(main.querySelectorAll("[data-combo]")).toHaveLength(4);

    const projectCards = inGroup("project");
    for (const [index, card] of projectCards.entries()) {
      const agent = HERO_AGENT_CARDS[index]!;
      const stage = card.querySelector<HTMLElement>("[data-npc-model]");
      expect(stage, agent.id).not.toBeNull();
      expect(stage!.getAttribute("data-npc-model"), agent.id).toBe(agent.modelUrl);
      expect(existsSync(path.join(DIST_DIR, agent.modelUrl.replace(/^\//, ""))), agent.modelUrl).toBe(true);
      if (index < 2) {
        expect(stage!.hasAttribute("data-npc-defer"), agent.id).toBe(false);
      } else {
        expect(stage!.getAttribute("data-npc-defer"), agent.id).toBe("interaction");
      }
      const dialog = card.querySelector<HTMLDialogElement>("dialog[data-npc-dialog]");
      expect(dialog, agent.id).not.toBeNull();
      expect(dialog!.getAttribute("closedby"), agent.id).toBe("any");
      expect(dialog!.querySelector("img")?.getAttribute("alt"), agent.id).toContain("Hero Agent");
      expect(card.querySelectorAll("[data-agent-tab]")).toHaveLength(2);
    }
  });

  it("orders every card's lines: name, then job, then link, then disclosure", () => {
    for (const card of cards) {
      const lines = [
        card.querySelector(".hall-card__title"),
        card.querySelector("[data-what]"),
        card.querySelector("a[data-where], a[data-repo]"),
        card.querySelector("[data-disclosure]"),
      ];
      expect(lines.map((el) => el !== null), card.dataset.agent).toEqual([true, true, true, true]);
      for (let i = 1; i < lines.length; i += 1) {
        expect(lines[i - 1]!.compareDocumentPosition(lines[i]!) & Node.DOCUMENT_POSITION_FOLLOWING, `${card.dataset.agent}: line ${i + 1}`).toBeTruthy();
      }
    }
  });

  it("draws each site keeper's thumbnail <= 128 px, lazy, with Hero Agent alt text and valid srcset", () => {
    for (const card of inGroup("site")) {
      const img = card.querySelector("img")!;
      expect(img.getAttribute("alt"), card.dataset.agent).toContain("Hero Agent");
      expect(img.getAttribute("loading"), card.dataset.agent).toBe("lazy");
      expect(img.getAttribute("decoding"), card.dataset.agent).toBe("async");
      for (const attr of ["width", "height"]) {
        const px = Number(img.getAttribute(attr));
        expect(px, `${card.dataset.agent} ${attr}`).toBeGreaterThan(0);
        expect(px, `${card.dataset.agent} ${attr}`).toBeLessThanOrEqual(THUMB_MAX);
      }
      const pic = card.querySelector<HTMLElement>("[data-agent-pic]")!;
      const name = (pic.dataset.agentPic ?? "").replace(/^brand\//, "");
      const pulled = Object.hasOwn(BRAND_SIZES, name) ? BRAND_SIZES[name] : undefined;
      expect(pulled, `${card.dataset.agent}: ${name}`).toBeDefined();
      const entries = (img.getAttribute("srcset") ?? "").split(",").map((e) => e.trim().split(/\s+/));
      for (const [url, w] of entries) {
        const width = Number.parseInt(w ?? "", 10);
        expect(url, card.dataset.agent).toMatch(new RegExp(`^/art/brand/${name}-${width}\\.webp\\?v=[0-9a-f]{8}$`));
        expect(pulled!.widths).toContain(width);
      }
    }
  });

  it("shows Legallas with its exact legal disclosure", () => {
    const legallas = SOURCE_CHARACTERS.find((c) => c.name === "Legallas");
    expect(legallas?.agents_page).toBe(true);
    const card = main.querySelector("[data-agent='legallas']");
    expect(card).not.toBeNull();
    expect(text(card!.querySelector("[data-disclosure]"))).toBe(legallas!.disclosure);
  });

  it("links each keeper to where it works on this site", () => {
    for (const card of inGroup("site")) {
      const href = card.querySelector("a[data-where]")?.getAttribute("href") ?? "";
      expect(href, card.dataset.agent).toMatch(/^\/[a-z-]+\/$/);
      expect(existsSync(path.join(DIST_DIR, href, "index.html")), `${card.dataset.agent}: ${href}`).toBe(true);
    }
  });

  it("keeps project links and install apps scoped to repo, internal pages, and ai_recommend.yaml apps", () => {
    for (const card of inGroup("project")) {
      const character = SHOWN_CHARACTERS.find((c) => c.name.toLowerCase() === card.dataset.agent)!;
      const repo = `https://github.com/${character.repo}`;
      expect(card.querySelector("a[data-repo]")?.getAttribute("href"), card.dataset.agent).toBe(repo);
      for (const a of card.querySelectorAll("a[href]")) {
        const href = a.getAttribute("href")!;
        const isInternal =
          href === "/colympus/" ||
          href === "/colympus/app/" ||
          href.startsWith("/connect/#") ||
          (/^\/[a-z-]+-app\/$/.test(href) && existsSync(path.join(DIST_DIR, href, "index.html")));
        const ok = isInternal || href === repo || href.startsWith(`${repo}#`) || href.startsWith(`${repo}/`) || AI_HOSTS.has(new URL(href).hostname);
        expect(ok, `${card.dataset.agent}: ${href}`).toBe(true);
      }
      const installs = [...card.querySelectorAll<HTMLElement>("[data-install]")];
      expect(installs.length, card.dataset.agent).toBeGreaterThan(0);
      for (const i of installs) expect(ALLOWED_INSTALL_APPS.has(i.dataset.install!), `${card.dataset.agent}: ${i.dataset.install}`).toBe(true);
    }
  });

  it("lists all 9 individual keeper MCP entries (5 primary + 4 aliases in details) synced with server-cards.ts", () => {
    const expectedIds = SERVER_CARD_TARGETS.filter((id) => id !== "coloradostartups");
    const primaryCards = [...main.querySelectorAll("[data-keeper-mcps-primary] [data-keeper-mcp-row]")];
    const aliasRows = [...main.querySelectorAll("details.mcp-aliases [data-keeper-mcps-aliases] [data-keeper-mcp-row]")];
    expect(primaryCards).toHaveLength(5);
    expect(aliasRows).toHaveLength(4);
    const allRows = [...primaryCards, ...aliasRows];
    expect(allRows).toHaveLength(expectedIds.length);
    for (const id of expectedIds) {
      const row = main.querySelector(`[data-keeper-mcp-row="${id}"]`);
      expect(row, id).not.toBeNull();
      expect(row!.querySelector("code")?.textContent).toBe(`https://coloradostartups.org/mcp/${id}`);
      expect(row!.querySelector(`a[href="/connect/#${id}"]`)).not.toBeNull();
      expect(row!.querySelector(".keeper-disclosure")?.textContent).toContain("Hero Agent");
    }
    expect(main.querySelector("[data-mcp-featured] code")?.textContent).toBe("https://coloradostartups.org/mcp");
  });

  it("keeps up-front JS <= 75 KB gzipped with no static Three.js chunks", () => {
    const { upFront, lazy } = collectJs(page);
    const upFrontGz = gz(upFront);
    const lazyGz = gz(lazy);
    console.info(`/agents/: up front ${(upFrontGz / 1024).toFixed(1)} KB gzipped, on demand ${(lazyGz / 1024).toFixed(1)} KB gzipped`);
    expect(upFrontGz).toBeLessThanOrEqual(UP_FRONT_JS_BUDGET);
    expect([...upFront].some((f) => /npc-stage-3d|npc-props|stage-shared|three/i.test(path.basename(f)))).toBe(false);
  });

  it("passes axe structure and ARIA checks", async () => {
    expect(await axeViolations(rawHtml)).toEqual([]);
  });

  it("is in the sitemap, has its OG card, and orders headings cleanly", () => {
    expect(sitemapPaths()).toContain("/agents/");
    const og = page.querySelector('meta[property="og:image"]')?.getAttribute("content") ?? "";
    expect(new URL(og).pathname).toBe("/og/agents.jpg");
    expect(existsSync(path.join(DIST_DIR, "og/agents.jpg"))).toBe(true);
    const levels = [...main.querySelectorAll("h1, h2, h3, h4")].map((h) => Number(h.tagName[1]));
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i += 1) expect(levels[i]! - levels[i - 1]!).toBeLessThanOrEqual(1);
  });
});

describe("links to /agents/", () => {
  it("from the footer's About group, on this page and the home page", () => {
    for (const rel of ["agents/index.html", "index.html"]) {
      const about = doc(rel).querySelector('.site-footer nav[aria-label="About"]');
      expect(about?.querySelector("a[href='/agents/']"), rel).not.toBeNull();
    }
  });

  it("from the home page's closing Explore row, beside Meet the Team", () => {
    const row = doc("index.html").querySelector("main [data-explore-team-agents]")!;
    expect([...row.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([
      "/team/",
      "/agents/",
    ]);
  });

  it("from llms.txt", () => {
    expect(readDist("llms.txt")).toMatch(/^- \[Hero Agents\]\(https:\/\/coloradostartups\.org\/agents\/\): /m);
  });
});
