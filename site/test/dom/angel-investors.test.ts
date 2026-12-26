// DOM, Core-register zero-art, cross-collection slug uniqueness, JSON-LD Person,
// and privacy/copy checks for /angel-investors/ and its nominate/rate pages.
import { readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { readDist, SITE_DIR, sitemapPaths } from "./pages";

const REPO_ROOT = path.resolve(SITE_DIR, "..");

const doc = (file: string) => new DOMParser().parseFromString(readDist(file), "text/html");
const mainText = (file: string) => (doc(file).querySelector("main")?.textContent ?? "").replace(/\s+/g, " ").trim();

const ANGEL_SLUGS = readdirSync(path.join(REPO_ROOT, "data", "angel-investors", "angels"))
  .filter((f) => f.endsWith(".yaml"))
  .map((f) => f.replace(/\.yaml$/, ""));

describe("/angel-investors/ directory and workflows", () => {
  const html = readDist("angel-investors/index.html");
  const page = doc("angel-investors/index.html");
  const main = page.querySelector("main")!;

  it("renders all verified individual angel cards, LinkedIn links, Core-register UI (zero keeper art), and Investment Firms cross-link", () => {
    expect(ANGEL_SLUGS.length).toBeGreaterThanOrEqual(16);
    expect(page.querySelectorAll('article.angel-card[id^="angel-"]')).toHaveLength(ANGEL_SLUGS.length);
    expect(main.querySelectorAll('article.angel-card a[href*="linkedin.com/in/"]').length).toBe(ANGEL_SLUGS.length);
    for (const link of main.querySelectorAll<HTMLAnchorElement>('article.angel-card a[href*="linkedin.com/in/"]')) {
      expect(link.getAttribute("href")).toMatch(/^https:\/\/(?:www\.)?linkedin\.com\/in\/[^/?#\s]+\/?$/);
      expect(link.getAttribute("aria-label")).toMatch(/on LinkedIn \(opens in a new tab\)$/);
    }
    expect(main.querySelectorAll("[data-portrait], [data-art], .hall-seal, img[src*='/art/brand/'], img[src*='/art/avatars/']")).toHaveLength(0);
    expect(main.querySelector('a[href="/investors/"]')).not.toBeNull();
    expect(main.querySelector('a[href="/connect/#leaderbeard"]')).not.toBeNull();
    expect(main.querySelector('a[href="/angel-investors/nominate/"]')).not.toBeNull();
    expect(main.querySelector('a[href="/angel-investors/rate/"]')).not.toBeNull();
    expect(main.querySelector('a[href="/account/?claim=investor&entity_kind=individual#claims"]')).not.toBeNull();
    expect(main.querySelectorAll("[data-karma-sort-controls]")).toHaveLength(1);
    expect(main.querySelector<HTMLButtonElement>('button[data-sort-mode="karma"]')?.disabled).toBe(true);
    expect(main.querySelector("[data-tier-rubric]")).not.toBeNull();
    expect(page.querySelectorAll("#rate-karma")).toHaveLength(1);
    expect(mainText("angel-investors/index.html")).toContain("Leaderbeard is an AI-powered Hero Agent run by Colorado Startups");
  });

  it("emits ItemList + Person JSON-LD with LinkedIn sameAs and zero email addresses", () => {
    const raw = page.querySelector('script[type="application/ld+json"]')?.textContent ?? "{}";
    expect(raw).not.toMatch(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/);
    const jsonLd = JSON.parse(raw);
    const graph = Array.isArray(jsonLd["@graph"]) ? jsonLd["@graph"] : [];
    const itemList = graph.find((item: { "@type"?: string }) => item["@type"] === "ItemList");
    const people = graph.filter((item: { "@type"?: string }) => item["@type"] === "Person");
    expect(itemList?.numberOfItems).toBe(ANGEL_SLUGS.length);
    expect(people).toHaveLength(ANGEL_SLUGS.length);
    expect(
      people.every(
        (p: { sameAs?: string[] }) =>
          Array.isArray(p.sameAs) && /^https:\/\/(?:www\.)?linkedin\.com\/in\/[^/?#\s]+\/?$/.test(p.sameAs[0] ?? ""),
      ),
    ).toBe(true);
    expect(sitemapPaths()).toContain("/angel-investors/");
  });

  it("has zero emails, em dashes, spaced en dashes, or forbidden election words", () => {
    for (const file of [
      "angel-investors/index.html",
      "angel-investors/nominate/index.html",
      "angel-investors/rate/index.html",
    ]) {
      const text = mainText(file);
      expect(text, file).not.toMatch(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/);
      expect(text, file).not.toContain("\u2014");
      expect(text, file).not.toContain(" \u2013 ");
      const forbiddenElection = ["vo" + "te", "vot" + "ing", "vot" + "er", "ball" + "ot", "elec" + "tion", "candi" + "date", "endor" + "se"];
      expect(text.toLowerCase(), file).not.toMatch(new RegExp(`\\b(?:${forbiddenElection.join("|")})\\b`));
    }
    expect(html).not.toMatch(/#000(?:000)?\b|prefers-color-scheme\s*:\s*dark/i);
  });

  it("renders unique #rate-karma and 7-criterion rating form on /angel-investors/rate/", () => {
    const rate = doc("angel-investors/rate/index.html");
    expect(rate.querySelectorAll("#rate-karma")).toHaveLength(1);
    const form = rate.querySelector<HTMLFormElement>('form[data-rating-form][action="/api/fan-rate"]');
    expect(form).not.toBeNull();
    expect(form!.querySelector<HTMLInputElement>('input[name="target_type"]')?.value).toBe("angel-investor");
    expect(form!.querySelectorAll("fieldset.criterion")).toHaveLength(7);
    expect(form!.querySelectorAll('input[type="radio"]')).toHaveLength(35);
    expect(form!.getAttribute("data-quest-id")).toBe("karma_angel_investors");
  });

  it("posts angel nomination fields to /api/angel-nominate with Turnstile", () => {
    const nom = doc("angel-investors/nominate/index.html");
    const form = nom.querySelector<HTMLFormElement>('form[action="/api/angel-nominate"]');
    expect(form).not.toBeNull();
    for (const name of [
      "angel_name",
      "angel_website",
      "hq_city",
      "hq_county",
      "base_year",
      "past_year_personal_capital_usd",
      "past_year_colorado_checks_count",
      "contact_name",
      "contact_email",
      "colorado_only_attestation",
      "consent_to_publish",
      "attestation",
      "website",
    ]) {
      expect(form!.querySelector(`[name="${name}"]`), name).not.toBeNull();
    }
    expect(form!.querySelector(".cf-turnstile")).not.toBeNull();
  });

  it("keeps angel slugs strictly disjoint from all investment firm slugs", () => {
    const firmSlugs = new Set(
      readdirSync(path.join(REPO_ROOT, "data", "investors", "firms"))
        .filter((f) => f.endsWith(".yaml"))
        .map((f) => f.replace(/\.yaml$/, "")),
    );
    expect(ANGEL_SLUGS.length).toBeGreaterThanOrEqual(16);
    expect(firmSlugs.size).toBe(107);
    const collisions = ANGEL_SLUGS.filter((slug) => firmSlugs.has(slug));
    expect(collisions).toEqual([]);
  });

  it("ships open-data JSON with all individual angel investors and Markdown twin", () => {
    const json = JSON.parse(readDist("data/angel-investors.json")) as { id: string }[];
    expect(json).toHaveLength(ANGEL_SLUGS.length);
    const md = readDist("angel-investors/index.md");
    expect(md).toContain("# Colorado Angel Investors");
    expect(md).toContain("/investors/");
    expect(md).toContain("LinkedIn");
    expect(md).not.toMatch(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/);
  });
});
