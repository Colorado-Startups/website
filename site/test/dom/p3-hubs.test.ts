// P3 visual-first hubs over the built site. Run `npm run build` first; test:dom does.
import { describe, expect, it } from "vitest";

import { readDist } from "./pages";
import { CONTRIBUTORS_SNAPSHOT } from "../../src/lib/leaderboard/contributors";

const doc = (file: string) => new DOMParser().parseFromString(readDist(file), "text/html");
const text = (file: string) => doc(file).body.textContent ?? "";
const jsonLd = (page: Document, type: string) =>
  [...page.querySelectorAll<HTMLScriptElement>('script[type="application/ld+json"]')]
    .map((s) => {
      try {
        return JSON.parse(s.textContent ?? "{}");
      } catch {
        return {};
      }
    })
    .find((j) => j["@type"] === type || (Array.isArray(j["@graph"]) && j["@graph"].some((x: { "@type"?: string }) => x["@type"] === type)));

describe("P3 hubs", () => {
  it("/event-calendar/ exposes every subscribe and contribute action", () => {
    const page = doc("event-calendar/index.html");
    for (const href of [
      "https://calendar.google.com/calendar/render?cid=webcal%3A%2F%2Fcoloradostartups.org%2Fcalendar.ics",
      "webcal://coloradostartups.org/calendar.ics",
      "https://outlook.office.com/calendar/0/addfromweb?url=webcal%3A%2F%2Fcoloradostartups.org%2Fcalendar.ics&name=Colorado%20Startups%20Events",
      "https://outlook.live.com/calendar/0/addfromweb?url=webcal%3A%2F%2Fcoloradostartups.org%2Fcalendar.ics&name=Colorado%20Startups%20Events",
      "/event-calendar/submit/",
      "/connect/#calendriel",
      "https://github.com/Colorado-Startups/events/issues",
      "https://github.com/orgs/Colorado-Startups/projects/20",
    ]) expect(page.querySelector(`a[href="${href}"]`), href).not.toBeNull();
    expect(page.body.textContent).toContain("Calendriel is a Colorado Startups Hero Agent");
  });

  it("/event-calendar/submit/ posts the backend fields with Turnstile, honeypot and dynamic regions", () => {
    const page = doc("event-calendar/submit/index.html");
    const form = page.querySelector<HTMLFormElement>('form[action="/api/event-submit"]');
    expect(form).not.toBeNull();
    for (const name of ["title", "start_iso", "end_iso", "location", "url", "organizer", "region", "notes", "submitter_email", "website", "ts", "loaded_at"]) {
      expect(form!.querySelector(`[name="${name}"]`), name).not.toBeNull();
    }
    expect(form!.querySelector('select[name="region"]')!.textContent).toContain("statewide");
    expect(form!.querySelector(".cf-turnstile")).not.toBeNull();
    expect(page.body.textContent).toContain("publish right away");
    expect(page.body.textContent).not.toContain("A person reviews each event");
  });

  it("/ecosystem-canvas/category/funding/ is crawlable and has ItemList JSON-LD", () => {
    const page = doc("ecosystem-canvas/category/funding/index.html");
    expect(page.querySelector('a[href="/ecosystem-canvas/"]')).not.toBeNull();
    expect(page.querySelector('a[href="/connect/#knowstor"]')).not.toBeNull();
    expect(page.querySelectorAll(".resource-card").length).toBeGreaterThan(50);
    expect(jsonLd(page, "ItemList")).toBeTruthy();
  });

  it("/perks/ renders 12 Startup Perk anchors, filters, traps and OfferCatalog JSON-LD", () => {
    const page = doc("perks/index.html");
    expect(page.querySelectorAll('[id^="p-"]')).toHaveLength(12);
    expect(page.querySelector("#p-notion-startups")).not.toBeNull();
    expect(page.querySelector("#p-github-startups")).not.toBeNull();
    expect(page.querySelectorAll("[data-category-filter]")).toHaveLength(4);
    expect(page.querySelectorAll("[data-bucket-filter]")).toHaveLength(3);
    expect(page.body.textContent).toContain("card required");
    expect(page.body.textContent).toContain("Perkules is a Colorado Startups Hero Agent");
    expect(jsonLd(page, "OfferCatalog")).toBeTruthy();
  });

  it("/startup-credits/ renders 35 credit program anchors, filters, traps and OfferCatalog JSON-LD", () => {
    const page = doc("startup-credits/index.html");
    expect(page.querySelectorAll('[id^="p-"]')).toHaveLength(35);
    expect(page.querySelector("#p-aws-activate")).not.toBeNull();
    expect(page.querySelector("#p-databricks-for-startups")).not.toBeNull();
    expect(page.querySelectorAll("[data-category-filter]")).toHaveLength(3);
    expect(page.querySelectorAll("[data-bucket-filter]")).toHaveLength(3);
    expect(page.body.textContent).toContain("card required");
    expect(page.body.textContent).toContain("Perkules is a Colorado Startups Hero Agent");
    expect(jsonLd(page, "OfferCatalog")).toBeTruthy();
  });

  it("/investors/ renders all 107 cards, Investors label, Angels cross-link, and structured data", () => {
    const page = doc("investors/index.html");
    expect(page.querySelectorAll('article[id^="investor-"]')).toHaveLength(107);
    expect(page.body.textContent).toContain("Colorado Investors");
    expect(page.body.textContent).toContain("Submissions and World Impact Karma ratings are open now: submit past-year verified Amount Invested ($) or rate firms below.");
    expect(page.body.textContent).toContain("Leaderbeard is an AI-powered Hero Agent run by Colorado Startups");
    expect(page.querySelector('a[href="/connect/#leaderbeard"]')).not.toBeNull();
    expect(page.querySelector('a[href="/angel-investors/"]')).not.toBeNull();
    expect(page.querySelector('a[href="/investors/nominate/"]')).not.toBeNull();
    expect(page.querySelector('a[href="/investors/rate/"]')).not.toBeNull();
    expect(jsonLd(page, "ItemList")).toBeTruthy();
    expect(jsonLd(page, "FinancialService")).toBeTruthy();
  });

  it("/investors/nominate/ posts past-year private figures to the backend", () => {
    const page = doc("investors/nominate/index.html");
    const form = page.querySelector<HTMLFormElement>('form[action="/api/investor-nominate"]');
    expect(form).not.toBeNull();
    for (const name of [
      "firm_name",
      "firm_website",
      "hq_county",
      "reporting_year",
      "past_year_colorado_deployed_usd",
      "past_year_colorado_deals_count",
      "total_aum_usd",
      "colorado_only_attestation",
      "website",
    ]) {
      expect(form!.querySelector(`[name="${name}"]`), name).not.toBeNull();
    }
    for (const legacy of ["base_year", "colorado_deployed_3yr_usd", "past_year_invested_usd", "colorado_deals_3yr_count"]) {
      expect(form!.querySelector(`[name="${legacy}"]`), legacy).toBeNull();
    }
    const nominatePage = doc("leaderboard/nominate/index.html");
    for (const name of ["reporting_year", "high_comp_employees_over_220k", "fte_headcount"]) {
      expect(nominatePage.querySelector(`input[name="${name}"]`), name).not.toBeNull();
    }
    for (const legacy of [
      "past_year_revenue_usd",
      "past_year_funding_usd",
      "past_year_costs_usd",
      "funding_verification_url",
      "base_year",
      "base_year_revenue_usd",
      "current_year_revenue_usd",
      "base_year_funding_usd",
      "current_3yr_funding_usd",
    ]) {
      expect(nominatePage.querySelector(`input[name="${legacy}"]`), legacy).toBeNull();
    }
    expect(form!.querySelector(".cf-turnstile")).not.toBeNull();
  });

  it("all 7 rating forms show sign-in gate, omit rater_email, post exact target types, and have a unique #rate-karma id", () => {
    for (const [file, target, questKey, questId] of [
      ["leaderboard/rate/index.html", "startup", "karma-startups", "karma_startups"],
      ["investors/rate/index.html", "investor", "karma-investors", "karma_investors"],
      ["angel-investors/rate/index.html", "angel-investor", "karma-angel-investors", "karma_angel_investors"],
      ["sponsor-leaderboard/rate/index.html", "sponsor", "karma-sponsors", "karma_sponsors"],
      ["mentors/rate/index.html", "mentor", "karma-mentors", "karma_mentors"],
      ["economic-development/rate/index.html", "economic-development", "karma-economic-development", "karma_economic_development"],
      ["contributors/rate/index.html", "contributor", "karma-contributors", "karma_contributors"],
    ] as const) {
      const page = doc(file);
      expect(page.querySelectorAll("#rate-karma"), file).toHaveLength(1);
      const guestGate = page.querySelector<HTMLElement>("[data-rating-guest-gate]");
      expect(guestGate, file).not.toBeNull();
      expect(guestGate!.hidden, file).toBe(false);
      expect(guestGate!.querySelector<HTMLAnchorElement>("[data-rating-login-link]")?.getAttribute("href"), file).toContain(
        "/login/?next=",
      );
      const unverifiedGate = page.querySelector<HTMLElement>("[data-rating-unverified-gate]");
      expect(unverifiedGate, file).not.toBeNull();
      const verifyHref = unverifiedGate!.querySelector<HTMLAnchorElement>("[data-rating-verify-link]")?.getAttribute("href");
      expect(verifyHref, file).toMatch(/^\/account\/\?next=.*#settings$/);
      const form = page.querySelector<HTMLFormElement>('form[data-rating-form][action="/api/fan-rate"]');
      expect(form, file).not.toBeNull();
      expect(form!.hidden, file).toBe(true);
      const lookupError = form!.querySelector<HTMLElement>("[data-rating-lookup-error]");
      expect(lookupError, file).not.toBeNull();
      expect(lookupError!.hidden, file).toBe(true);
      expect(lookupError!.querySelector("[data-rating-retry]"), file).not.toBeNull();
      expect(form!.getAttribute("data-quest-key")).toBe(questKey);
      expect(form!.getAttribute("data-quest-id")).toBe(questId);
      expect(form!.getAttribute("data-fast-path")).toBe("verified-member");
      expect(form!.querySelector<HTMLInputElement>('input[name="target_type"]')?.value).toBe(target);
      expect(form!.querySelectorAll("fieldset.criterion")).toHaveLength(7);
      expect(form!.querySelectorAll('input[type="radio"]')).toHaveLength(35);
      expect(form!.querySelector('input[name="rater_email"]')).toBeNull();
      expect(form!.querySelector(".cf-turnstile")).not.toBeNull();
    }
  });

  it("/leaderboard/ names the 7 criteria, weights total 100 percent and opens Karma & submissions now", () => {
    const page = doc("leaderboard/index.html");
    expect(page.querySelectorAll("#rate-karma")).toHaveLength(1);
    expect(page.querySelector('a[href="/leaderboard/rate/"]')).not.toBeNull();
    expect(doc("sponsor-leaderboard/index.html").querySelectorAll("#rate-karma")).toHaveLength(1);
    expect(page.querySelector('a[href="/connect/#leaderbeard"]')).not.toBeNull();
    expect(page.body.textContent).toContain("Startup Fan Favorites (7 Criteria)");
    expect(page.body.textContent).toContain("m = 10");
    expect(page.body.textContent).toContain("World Impact Karma ratings are open now");
    expect(page.body.textContent).not.toContain("fastest-growing companies in Colorado");
    expect(page.body.textContent).toContain("Leaderbeard is an AI-powered Hero Agent run by Colorado Startups");
  });

  it("/connect/ exposes the 5 canonical MCP selector anchors and the 14 curated desktop-first app cards", () => {
    const page = doc("connect/index.html");
    for (const id of ["coloradostartups", "leaderbeard", "knowstor", "perkules", "calendriel"]) {
      expect(page.querySelector(`#${id}[data-keeper]`), id).not.toBeNull();
    }
    expect(page.body.textContent).not.toContain("Single-board compatibility aliases");
    expect(page.querySelectorAll("[data-client]")).toHaveLength(14);
    expect(page.querySelectorAll('[id^="cfg-"]')).toHaveLength(0);
    for (const id of [
      "prompt-opencode",
      "alt-opencode-cli",
      "prompt-zed",
      "prompt-deepseek-harness",
      "alt-deepseek-harness-cli",
      "prompt-cline",
      "alt-cline-cli",
      "prompt-open-webui",
      "prompt-goose",
      "alt-goose-cli",
      "prompt-hermes",
      "alt-hermes-cli",
      "prompt-openai",
      "prompt-gemini",
      "alt-gemini-cli",
      "prompt-claude",
      "alt-claude-cli",
      "prompt-codex",
      "alt-codex-cli",
      "prompt-github-copilot",
      "alt-github-copilot-vscode",
      "alt-github-copilot-cli",
      "prompt-m365-copilot",
      "alt-m365-copilot-cli",
      "prompt-grok-chat",
      "prompt-any",
    ]) {
      expect(page.getElementById(id), id).not.toBeNull();
    }
  });

  it("/agents/ discloses the 4 canonical Hero Agent topic MCP servers", () => {
    const page = doc("agents/index.html");
    for (const [keeper, slug] of [
      ["Leaderbeard", "leaderbeard"],
      ["Knowstor", "knowstor"],
      ["Perkules", "perkules"],
      ["Calendriel", "calendriel"],
    ] as const) {
      expect(page.body.textContent).toContain(`${keeper} is a Hero Agent run by Colorado Startups`);
      expect(page.querySelector(`a[href="/connect/#${slug}"]`), keeper).not.toBeNull();
    }
  });

  it("/investors/ exposes the 5-tier Founder Rating Rubric, 24-month decay, and gating notice cleanly", () => {
    const page = doc("investors/index.html");
    const rubric = page.querySelector("[data-tier-rubric]");
    expect(rubric).not.toBeNull();
    const textBody = page.body.textContent ?? "";
    expect(textBody).toContain("Founder Rating Tier Rubric");
    expect(textBody).toContain("24-month half-life");
    for (const label of ["Backer Titan", "Ally Dwarf", "Partner Gnome", "Slow-Walk Gremlin", "Greedy Goblin"]) {
      expect(textBody).toContain(label);
    }
    expect(textBody).toContain("All five tiers, including Gremlin and Goblin caution tiers, publish publicly");
    expect(textBody).not.toContain("Gated (verified");

    // Character-register rubric tables render all 5 mascot portraits; Core-register hubs stay text-only.
    for (const file of [
      "leaderboard/index.html",
      "investors/index.html",
      "mentors/index.html",
      "contributors/index.html",
    ]) {
      const hubDoc = doc(file);
      const portraits = [...hubDoc.querySelectorAll<HTMLImageElement>("[data-tier-rubric] img.karma-rubric__portrait")];
      expect(portraits, file).toHaveLength(5);
      for (const img of portraits) {
        expect(img.getAttribute("src"), file).toMatch(/^\/art\/brand\/karma-tier-(titan|dwarf|gnome|gremlin|goblin)-512\.webp\?v=[0-9a-f]{8}$/);
      }
    }
    const econDevDoc = doc("economic-development/index.html");
    expect(econDevDoc.querySelector("[data-tier-rubric]")).not.toBeNull();
    expect(econDevDoc.querySelectorAll("main img[src*='/art/brand/']")).toHaveLength(0);
  });

  it("new P3 pages carry no forbidden rating words or long dashes", () => {
    for (const file of [
      "event-calendar/index.html",
      "event-calendar/submit/index.html",
      "ecosystem-canvas/category/funding/index.html",
      "perks/index.html",
      "startup-credits/index.html",
      "investors/index.html",
      "investors/nominate/index.html",
      "sponsor-leaderboard/nominate/index.html",
      "mentors/nominate/index.html",
      "leaderboard/rate/index.html",
      "investors/rate/index.html",
      "sponsor-leaderboard/index.html",
      "sponsor-leaderboard/rate/index.html",
      "mentors/index.html",
      "mentors/rate/index.html",
      "contributors/index.html",
      "contributors/rate/index.html",
      "connect/index.html",
      "agents/index.html",
    ]) {
      const body = text(file).toLowerCase();
      const forbiddenWords = ["vo" + "te", "vot" + "ing", "vot" + "er", "ball" + "ot"];
      expect(body, file).not.toMatch(new RegExp(`\\b(${forbiddenWords.join("|")})\\b`));
      expect(body, file).not.toContain("\u2014");
      expect(body, file).not.toContain(" \u2013 ");
    }
  });

  it("/contributors/ and /contributors/rate/ render synced contributor data and seven criteria", () => {
    const hub = doc("contributors/index.html");
    const hubText = hub.body.textContent ?? "";
    expect(hub.getElementById("page-title")).not.toBeNull();
    expect(hubText).toContain("Contributor Leaderboard");
    expect(hubText).toContain("|additions| + |deletions|");
    expect(hubText).toContain("paul-co-startups");
    expect(hub.querySelector('a[href="/contributors/rate/"]')).not.toBeNull();
    expect(hub.querySelector('[data-contributor-rating-slot="soul-craft"]')).not.toBeNull();
    const firstRow = hub.querySelector(".cb-row");
    expect(firstRow?.getAttribute("data-handle")).toBe("paul-co-startups");
    expect(firstRow?.getAttribute("data-search") ?? "").toContain(".github");
    expect(hub.querySelector('img[src*="avatars.githubusercontent.com"]')).toBeNull();
    const rows = [...hub.querySelectorAll(".cb-row")];
    expect(rows).toHaveLength(CONTRIBUTORS_SNAPSHOT.contributors.length);
    for (const c of CONTRIBUTORS_SNAPSHOT.contributors) {
      const row = hub.querySelector(`.cb-row[data-handle="${c.id}"]`);
      expect(row, c.id).not.toBeNull();
      const rowText = row!.textContent ?? "";
      expect(rowText).toContain(`${c.commits.toLocaleString("en-US")} ${c.commits === 1 ? "commit" : "commits"}`);
      expect(rowText).toContain(`${c.repos_count.toLocaleString("en-US")} ${c.repos_count === 1 ? "repo" : "repos"}`);
      expect(rowText).not.toMatch(/\b1\s+(commits|repos)\b/);
    }

    const rate = doc("contributors/rate/index.html");
    const rateText = rate.body.textContent ?? "";
    expect(rateText).toContain("Rate a Contributor (7 Criteria)");
    expect(rateText).toContain("Clean Craft & Debt Slayer");
    const craftGroup = rate.querySelector('[role="radiogroup"][aria-label="Clean Craft & Debt Slayer score"]');
    const craftDescId = craftGroup?.getAttribute("aria-describedby") ?? "";
    expect(craftDescId).not.toBe("");
    expect(rate.getElementById(craftDescId)?.textContent).toContain("Fragile hacks");
    expect(rate.querySelector('input[name="target_type"]')?.getAttribute("value")).toBe("contributor");
  });

  it("publishes all five Karma tiers publicly across all seven leaderboard hubs with zero gated labels", () => {
    for (const [file, min] of [
      ["leaderboard/index.html", 5],
      ["investors/index.html", 5],
      ["angel-investors/index.html", 5],
      ["sponsor-leaderboard/index.html", 5],
      ["mentors/index.html", 5],
      ["economic-development/index.html", 5],
      ["contributors/index.html", 10],
    ] as const) {
      const html = doc(file).body.textContent ?? "";
      expect(html, file).not.toContain("Gated (verified");
      expect(html, file).not.toContain("Founder feedback gated to");
      const matches = html.match(new RegExp(`Public at N >= ${min}`, "g")) ?? [];
      expect(matches, `${file} expected 5 public tiers`).toHaveLength(5);
    }
  });
});
