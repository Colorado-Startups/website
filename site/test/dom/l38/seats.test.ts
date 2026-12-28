// L38 over the built site (run `npm run build` first; test:content does):
// the four volunteer seat pages at /get-involved/<seat id>/ keep the kit
// owner's rules, and /get-involved/ links each seat to its page.
//
//   1  the status line: "An unpaid volunteer role." (decision 67)
//   2  no banned word in visible text; costs are "reimbursed"
//   3  Guildalf is a Hero Agent in every sentence that names it
//   4  every figure is a fact in facts.yaml with its footnote, and facts that
//      share a source share one footnote
//   5  maps carry no numbers
//   6  diagrams show helpers, never investors
//   7  step 3 promises an interview only if it looks like a fit
//   8  the hero button jumps to #how-to-apply; the apply link is exact
// Each matcher runs on a known-bad and a known-clean sample before it runs on
// the pages.
import { readFileSync } from "node:fs";
import path from "node:path";

import { PositionSchema } from "@cs/shared";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { UNPAID_VOLUNTEER_LINE } from "../../../src/components/positions/positions";
import { axeViolations } from "../l9/axe";
import { readDist, SITE_DIR, sitemapPaths } from "../pages";

interface Fact {
  value: string;
  label: string;
  source: string;
  url: string;
  read: string;
  short: string;
  bar?: string;
}

const DATA = path.resolve(SITE_DIR, "..", "data", "positions");
const positions = (parse(readFileSync(path.resolve(SITE_DIR, "..", "data", "team", "positions.yaml"), "utf8")) as unknown[]).map((p) =>
  PositionSchema.parse(p),
);
const facts = parse(readFileSync(path.join(DATA, "facts.yaml"), "utf8")) as Record<string, Fact>;
const common = parse(readFileSync(path.join(DATA, "common.yaml"), "utf8")) as {
  courses: Record<string, { title: string; url: string }>;
  steps: { title: string; body: string }[];
};
const SEATS = positions.filter((p) => p.status === "open" && p.apply?.open).map((p) => p.id);
const titleOf = (id: string) => positions.find((p) => p.id === id)!.title;

const doc = (html: string) => new DOMParser().parseFromString(html, "text/html");
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;

// ---- Matchers ------------------------------------------------------------------------------

/** Decision 67's banned words, whole words, any case. "Unpaid" and "reimbursed" pass. */
const BANNED = /\b(?:paid|pays?|salar(?:y|ies)|stipends?|hiring|hires?|hired|jobs?|contributors?)\b/i;

const SENTENCE = /(?<=[.!?])\s+/;
const BLOCK = "p, li, h1, h2, h3, h4, h5, h6, figcaption, td, th, caption, dt, dd, title, desc, text, span, strong, a, div";

/** Sentences that name a keeper and do not say "Hero Agent". */
function keeperProblems(page: Document | Element): string[] {
  const problems: string[] = [];
  const sentences = new Set<string>();
  const root = "body" in page ? page.body : page;
  for (const el of [root, ...root.querySelectorAll("*")]) {
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "").join("");
    if (/Guildalf|Resourcus|Publicus/.test(own)) {
      const block = el.closest(BLOCK) ?? el;
      for (const s of text(block).split(SENTENCE)) sentences.add(s);
    }
    for (const attr of ["alt", "aria-label", "title"]) {
      const value = el.getAttribute(attr);
      if (value && /Guildalf|Resourcus|Publicus/.test(value)) for (const s of value.split(SENTENCE)) sentences.add(s);
    }
  }
  for (const s of sentences) {
    if (!/Guildalf|Resourcus|Publicus/.test(s)) continue;
    if (!/\bHero Agents?\b/i.test(s)) problems.push(`no disclosure: "${s}"`);
  }
  return problems;
}

/** Text inside <main> with a digit that is not a footnoted fact, a footnoted course length or a step ordinal. */
function strayFigures(main: Element): string[] {
  const out: string[] = [];
  const walker = main.ownerDocument.createTreeWalker(main, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const value = n.textContent ?? "";
    if (!/\d/.test(value)) continue;
    const el = n.parentElement!;
    if (el.closest("[data-sources]")) continue;
    if (el.closest("[data-ordinal]")) continue;
    const holder = el.closest("[data-fact], [data-course], [data-course-total]");
    if (!holder || !holder.querySelector("a.seat-fn[href^='#source-']")) out.push(value.trim());
  }
  return out;
}

/** The Sources entry a footnote marker points to. */
function sourceFor(page: Document, marker: Element | null): Element | null {
  const href = marker?.getAttribute("href") ?? "";
  return href.startsWith("#") ? page.getElementById(href.slice(1)) : null;
}

describe("the matchers (self-tests)", () => {
  it("BANNED catches each banned word (known bad) and passes unpaid and reimbursed (known clean)", () => {
    for (const bad of ["a paid role", "We are hiring", "Hire a lead", "This job", "Pay is weekly", "A salary", "No stipend", "Every contributor"]) {
      expect(bad).toMatch(BANNED);
    }
    expect("An unpaid volunteer role. Coffees reimbursed against receipts. Employees welcome.").not.toMatch(BANNED);
  });

  it("keeperProblems flags a bare keeper (known bad) and passes disclosed ones (known clean)", () => {
    const bad = doc("<p>Guildalf greets you.</p>");
    expect(keeperProblems(bad)).toEqual([
      'no disclosure: "Guildalf greets you."',
    ]);
    const clean = doc('<p>Guildalf, a Hero Agent, greets you.</p><img alt="Guildalf, Keeper of the Doors: a Hero Agent.">');
    expect(keeperProblems(clean)).toEqual([]);
  });

  it("strayFigures flags a bare number (known bad) and passes a footnoted fact (known clean)", () => {
    const bad = doc("<main><p>Over 4,000 founders</p></main>").querySelector("main")!;
    expect(strayFigures(bad)).toEqual(["Over 4,000 founders"]);
    const clean = doc('<main><div data-fact="x"><span>82%</span><a class="seat-fn" href="#source-1">1</a></div></main>').querySelector("main")!;
    expect(strayFigures(clean)).toEqual([]);
  });
});

// ---- The four pages ------------------------------------------------------------------------

describe.each(SEATS)("/get-involved/%s/", (id) => {
  const source = readDist(`get-involved/${id}/index.html`);
  const page = doc(source);
  const main = page.querySelector("main")!;
  const title = titleOf(id);

  it("leads with the seat title and says the unpaid volunteer line once, in the hero (rule 1)", () => {
    expect(UNPAID_VOLUNTEER_LINE).toBe("An unpaid volunteer role.");
    expect(text(main.querySelector("h1"))).toBe(title);
    expect(count(text(main), UNPAID_VOLUNTEER_LINE)).toBe(1);
    expect(text(page.querySelector("[data-seat-hero] [data-unpaid-line]"))).toBe(UNPAID_VOLUNTEER_LINE);
  });

  it("has no banned word anywhere in seat copy, head included (rule 2)", () => {
    // Allow only the two site-wide chrome links pointing to the open-source Contributor Leaderboard;
    // every other word in body, head, meta, alt, and aria-label stays scanned for Decision 67.
    const bodyClone = page.body.cloneNode(true) as HTMLElement;
    for (const chromeLink of bodyClone.querySelectorAll('header #site-nav a[href="/contributors/"], footer a[href="/contributors/"]')) {
      chromeLink.remove();
    }
    expect(text(bodyClone)).not.toMatch(BANNED);
    expect(text(page.querySelector("title"))).not.toMatch(BANNED);
    for (const meta of page.querySelectorAll("meta[content]")) expect(meta.getAttribute("content") ?? "").not.toMatch(BANNED);
    for (const el of page.querySelectorAll("[alt], [aria-label]")) {
      expect(`${el.getAttribute("alt") ?? ""} ${el.getAttribute("aria-label") ?? ""}`).not.toMatch(BANNED);
    }
  });

  it("calls every keeper it names a Hero Agent, in that sentence (rule 3)", () => {
    expect(keeperProblems(page)).toEqual([]);
  });

  it("shows only figures from facts.yaml, each with its value and its footnote (rule 4)", () => {
    expect(strayFigures(main)).toEqual([]);
    const shown = [...main.querySelectorAll<HTMLElement>("[data-fact]")];
    expect(shown.length).toBeGreaterThan(0);
    for (const el of shown) {
      const fact = facts[el.dataset.fact!];
      expect(fact, el.dataset.fact).toBeDefined();
      expect(text(el.querySelector("[data-value]"))).toBe(fact!.value);
      const entry = sourceFor(page, el.querySelector("a.seat-fn"));
      expect(entry, el.dataset.fact).not.toBeNull();
      expect([...entry!.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toContain(fact!.url);
      expect(text(entry!.querySelector(`[data-source-fact='${el.dataset.fact}']`))).toBe(`${fact!.value} ${fact!.label}.`);
      if (el.matches(".seat-bar")) expect(text(el.querySelector(".seat-bar__label"))).toBe(fact!.bar ?? fact!.label);
    }
    expect(source).not.toContain("newsletter-reach");
  });

  it("gives facts that share a source one footnote, and numbers the Sources list in order (rule 4)", () => {
    const noteOf = new Map<string, string>();
    for (const el of main.querySelectorAll<HTMLElement>("[data-fact]")) {
      const fact = facts[el.dataset.fact!]!;
      const key = `${fact.source}\n${fact.url}`;
      const n = el.querySelector("a.seat-fn")!.getAttribute("href")!;
      if (noteOf.has(key)) expect(n, el.dataset.fact).toBe(noteOf.get(key));
      else noteOf.set(key, n);
    }
    expect(new Set(noteOf.values()).size).toBe(noteOf.size);
    const entries = [...main.querySelectorAll("[data-sources] li")];
    expect(entries.map((li) => li.id)).toEqual(entries.map((_, i) => `source-${i + 1}`));
    for (const li of entries) expect(text(li)).toMatch(/Read [A-Z][a-z]+ \d{1,2}, \d{4}\.$/);
  });

  it("cites the course lengths and total to LinkedIn, Hugging Face and Microsoft Learn, with each course linked", () => {
    const rows = [...main.querySelectorAll<HTMLElement>("[data-course]")];
    expect(rows.length).toBe(4);
    const entry = sourceFor(page, main.querySelector("[data-course-total] a.seat-fn"));
    expect(text(entry)).toContain("LinkedIn, Hugging Face and Microsoft Learn");
    for (const row of rows) {
      const course = common.courses[row.dataset.course!]!;
      expect(row.querySelector("a")?.getAttribute("href")).toBe(course.url);
      expect(sourceFor(page, row.querySelector("a.seat-fn"))).toBe(entry);
      expect([...entry!.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toContain(course.url);
    }
  });

  it("puts no numbers on its map, and gives every SVG a title or hides it (rule 5)", () => {
    const map = main.querySelector("[data-map] svg");
    expect(map).not.toBeNull();
    expect(map!.textContent).not.toMatch(/\d/);
    for (const svg of main.querySelectorAll("svg")) {
      if (svg.getAttribute("aria-hidden") === "true") continue;
      expect(svg.getAttribute("role")).toBe("img");
      expect(svg.querySelector("title")?.textContent?.length ?? 0).toBeGreaterThan(5);
    }
  });

  it("shows helpers, never investors, in its diagrams (rule 6)", () => {
    for (const svg of main.querySelectorAll("[data-network] svg, [data-map] svg")) expect(svg.textContent).not.toMatch(/investor/i);
  });

  // Each map and diagram carries a wide drawing and a phone drawing (#329);
  // seats.css shows one. Their ids differ, so aria-labelledby names one figure.
  it("draws each map and diagram twice, wide and for phones, with no repeated id", () => {
    const figures = [...main.querySelectorAll("figure[data-map], figure[data-network]")];
    expect(figures.length).toBeGreaterThan(0);
    for (const fig of figures) {
      expect(fig.querySelectorAll(".seat-figure__wide > svg")).toHaveLength(1);
      expect(fig.querySelectorAll(".seat-figure__narrow > svg.sv--narrow")).toHaveLength(1);
    }
    const ids = [...page.querySelectorAll("[id]")].map((el) => el.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    for (const svg of main.querySelectorAll("figure svg[aria-labelledby]")) {
      for (const ref of svg.getAttribute("aria-labelledby")!.split(" ")) expect(svg.querySelector(`[id='${ref}']`), ref).not.toBeNull();
    }
  });

  // seats.css sizes a .seat-split--figure's first column for a 680-unit
  // drawing, so its labels draw at 15 px or more beside the text (#367). A
  // figure in a plain split, or in the second column, would draw them smaller.
  it("puts each map and diagram in a split in that split's first column, sized for it", () => {
    for (const fig of main.querySelectorAll("figure[data-map], figure[data-network]")) {
      const split = fig.closest(".seat-split");
      if (!split) continue;
      expect(split.classList.contains("seat-split--figure"), fig.outerHTML.slice(0, 60)).toBe(true);
      expect(split.firstElementChild?.contains(fig)).toBe(true);
    }
    for (const split of main.querySelectorAll(".seat-split--figure")) {
      expect(split.firstElementChild?.querySelector("figure[data-map], figure[data-network]")).not.toBeNull();
    }
  });

  it("takes its three steps from roles.json word for word, and step 3 promises an interview only if it fits (rule 7)", () => {
    const steps = [...main.querySelectorAll("[data-steps] li")];
    expect(steps.map((li) => text(li.querySelector("h3")))).toEqual(common.steps.map((s) => s.title));
    expect(steps.map((li) => text(li.querySelector("p")))).toEqual(common.steps.map((s) => s.body));
    expect(text(steps[2])).toContain("If it looks like a fit, Paul sets up an interview");
  });

  it("sends its hero button to #how-to-apply, where the steps come before the apply link (rule 8)", () => {
    const target = page.getElementById("how-to-apply");
    expect(target?.tagName).toBe("SECTION");
    const buttons = [...page.querySelectorAll("[data-seat-hero] a.btn")];
    expect(buttons.length).toBeGreaterThan(0);
    for (const b of buttons) expect(b.getAttribute("href")).toBe("#how-to-apply");
    const steps = target!.querySelector("[data-steps]")!;
    const apply = target!.querySelector("a[data-apply]")!;
    expect(steps.compareDocumentPosition(apply) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("links its one apply button to the form with this seat chosen (rule 8)", () => {
    const links = [...page.querySelectorAll<HTMLAnchorElement>("a[href*='/get-involved/apply/']")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual([`/get-involved/apply/?role=${id}`]);
    expect(links[0]!.hasAttribute("data-apply")).toBe(true);
  });

  it("answers three questions in order, what, why and apply, and ends with its Sources", () => {
    expect([...main.querySelectorAll<HTMLElement>("[data-question]")].map((s) => s.dataset.question)).toEqual([
      "what",
      "why",
      "apply",
    ]);
    expect([...main.querySelectorAll("[data-question] > .wrap > .kicker")].map(text)).toEqual([
      "What you do",
      "Why it matters",
      "How to apply",
    ]);
    expect(main.lastElementChild?.hasAttribute("data-sources")).toBe(true);
  });

  // Paul, 2026-11-15: visual first, few words. Every word in <main>, the
  // Sources list and the figures' titles included, counted the way a reader
  // meets them: each figure once, so its phone drawing is left out.
  it("keeps <main> to 700 words or fewer", () => {
    const copy = main.cloneNode(true) as Element;
    for (const el of copy.querySelectorAll(".seat-figure__narrow")) el.remove();
    for (const el of copy.querySelectorAll("*")) el.append(" ");
    const words = text(copy).split(" ").filter((w) => /[A-Za-z0-9]/.test(w));
    expect(words.length).toBeLessThanOrEqual(700);
  });

  it("shows the perks, what you bring, and the seat's map", () => {
    expect(main.querySelector("[data-question='why'] [data-perks]")).not.toBeNull();
    expect(main.querySelector("[data-question='what'] [data-traits='bring']")).not.toBeNull();
    expect(main.querySelector("[data-question='why'] figure[data-map]")).not.toBeNull();
  });

  it("links peer seats and /get-involved/, never itself", () => {
    const hrefs = [...main.querySelectorAll("[data-other-seats] a")].map((a) => a.getAttribute("href"));
    const peerLinks = hrefs.filter((h) => h && h.startsWith("/get-involved/") && h !== "/get-involved/");
    expect(peerLinks.length).toBeGreaterThanOrEqual(3);
    expect(hrefs).not.toContain(`/get-involved/${id}/`);
    expect(hrefs).toContain("/get-involved/");
    for (const href of peerLinks) {
      expect(SEATS.map((s) => `/get-involved/${s}/`)).toContain(href);
    }
  });

  it("names the seat and says volunteer in its title and description, and carries no JSON-LD", () => {
    expect(text(page.querySelector("title"))).toBe(`${title}, a volunteer seat | Colorado Startups`);
    const description = page.querySelector("meta[name='description']")?.getAttribute("content") ?? "";
    expect(description).toContain(title);
    expect(description).toContain("volunteer");
    expect(page.querySelector("script[type='application/ld+json']")).toBeNull();
    expect(source).not.toMatch(/JobPosting/);
  });

  it("orders headings without skipping a level, keeps ids unique, and is in the sitemap", () => {
    const levels = [...main.querySelectorAll("h1, h2, h3, h4, h5, h6")].map((h) => Number(h.tagName[1]));
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i += 1) expect(levels[i]! - levels[i - 1]!).toBeLessThanOrEqual(1);
    const ids = [...page.querySelectorAll("[id]")].map((e) => e.id);
    expect(ids.filter((x, i) => ids.indexOf(x) !== i)).toEqual([]);
    expect(sitemapPaths()).toContain(`/get-involved/${id}/`);
  });

  it("passes axe (structure and ARIA)", async () => {
    expect(await axeViolations(source)).toEqual([]);
  });
});

describe("the 33 pages together", () => {
  const heads = SEATS.map((id) => doc(readDist(`get-involved/${id}/index.html`)));

  it("have unique titles and descriptions", () => {
    const titles = heads.map((p) => text(p.querySelector("title")));
    const descriptions = heads.map((p) => p.querySelector("meta[name='description']")?.getAttribute("content"));
    expect(new Set(titles).size).toBe(SEATS.length);
    expect(new Set(descriptions).size).toBe(SEATS.length);
  });
});

describe("/get-involved/ links each seat that takes applications to its page", () => {
  const page = doc(readDist("get-involved/index.html"));

  it("gives all 33 seat cards one Read about the role link, to a page that exists", () => {
    const links = [...page.querySelectorAll<HTMLAnchorElement>("[data-position] a[data-seat-page]")];
    expect(links.map((a) => a.closest<HTMLElement>("[data-position]")!.dataset.position).sort()).toEqual([...SEATS].sort());
    for (const a of links) {
      const seat = a.closest<HTMLElement>("[data-position]")!.dataset.position!;
      expect(a.getAttribute("href")).toBe(`/get-involved/${seat}/`);
      expect(text(a)).toBe(`Read about the role: ${titleOf(seat)}`);
      expect(() => readDist(`get-involved/${seat}/index.html`)).not.toThrow();
    }
  });

  it("reports accurate seat counts (3 Community Captains, 7 Regional Connectors, 17 City Hosts, 6 Public Repo Maintainers)", () => {
    const desc = page.querySelector('meta[name="description"]')?.getAttribute("content") ?? "";
    expect(desc).toContain("3 Community Captains, 7 Regional Connectors, 17 City Hosts, and 6 Public Repo Maintainers");
  });
});
