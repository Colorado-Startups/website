import { describe, expect, it } from "vitest";

import { readDist } from "../pages";

const html = readDist("index.html");
const home = new DOMParser().parseFromString(html, "text/html");
const hero = home.querySelector("main .hero")!;

describe("sunlit panoramic homepage hero", () => {
  it("renders the sunlit stage with backdrop, one unified pause toggle, and golden wind arcs", () => {
    const stage = hero.querySelector(".hero__stage");
    expect(stage).not.toBeNull();
    expect(stage?.hasAttribute("data-hero-stage")).toBe(true);
    const backdrop = hero.querySelector(".hero__backdrop");
    expect(backdrop).not.toBeNull();
    expect(backdrop?.hasAttribute("data-ambient-clip")).toBe(true);
    expect(backdrop?.getAttribute("aria-hidden")).toBe("true");
    expect(hero.querySelectorAll("[data-ambient-clip-toggle], [data-npc-pause]")).toHaveLength(0);
    const toggles = hero.querySelectorAll<HTMLButtonElement>("[data-hero-motion-toggle]");
    expect(toggles).toHaveLength(1);
    const toggle = toggles[0]!;
    expect(toggle.getAttribute("type")).toBe("button");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(toggle.hasAttribute("hidden")).toBe(true);
    expect(toggle.textContent?.trim()).toBe("Pause motion");
    const arcs = hero.querySelector(".hero__arcs");
    expect(arcs).not.toBeNull();
    expect(arcs?.getAttribute("aria-hidden")).toBe("true");
  });

  it("keeps data-region-clip off index.html and avoids autoplay", () => {
    expect(html).not.toContain("data-region-clip");
    const video = hero.querySelector("video");
    expect(video).not.toBeNull();
    expect(video?.getAttribute("preload")).toBe("none");
    expect(video?.hasAttribute("autoplay")).toBe(false);
    expect(video?.getAttribute("aria-hidden")).toBe("true");
  });

  it("renders the full-size 3D Gameia Join Community Quest with Hero Agent nameplate and guest sign-in gate", () => {
    expect(hero.id).toBe("join");
    const npc = hero.querySelector('[data-character-npc="gameia"][data-npc-instance="home-hero"]');
    expect(npc).not.toBeNull();
    const trigger = npc?.querySelector("[data-npc-open]");
    expect(trigger?.getAttribute("data-npc-model")).toBe("/art/quests/gameia.glb");
    expect(trigger?.getAttribute("data-npc-prop")).toBe("prism");
    expect(npc?.querySelector(".npc-stage__fallback--css")).not.toBeNull();
    expect(hero.querySelector(".hero__disclosure")).toBeNull();
    expect(hero.querySelector("[data-disclosure]")).toBeNull();
    expect(npc?.querySelector(".npc-stage__name")?.textContent?.trim()).toBe("Gameia");
    expect(npc?.querySelector(".npc-stage__hint")?.textContent?.trim().length).toBeGreaterThan(0);
    const dialogDisclosure = npc?.querySelector(".npc-parchment__disclosure")?.textContent?.trim() ?? "";
    expect(dialogDisclosure).toBe("Gameia is a Hero Agent.");
    expect(dialogDisclosure).not.toContain("AI agent");

    const guestGate = hero.querySelector<HTMLElement>("[data-join-guest-gate]");
    expect(guestGate).not.toBeNull();
    expect(guestGate?.hasAttribute("hidden")).toBe(false);
    expect(guestGate?.querySelector('a[href="/login/?mode=signup&next=%2F%23join"]')).not.toBeNull();
    expect(guestGate?.querySelector('a[href="/login/?next=%2F%23join"]')).not.toBeNull();
    expect(guestGate?.querySelector('a[href="/login/?mode=magic&next=%2F%23join"]')).not.toBeNull();

    const unverifiedGate = hero.querySelector<HTMLElement>("[data-join-unverified-gate]");
    expect(unverifiedGate?.hasAttribute("hidden")).toBe(true);
    expect(unverifiedGate?.querySelector('a[href="/account/?next=%2F%23join#settings"]')).not.toBeNull();

    const form = hero.querySelector<HTMLFormElement>("form[data-community-join-form]");
    expect(form).not.toBeNull();
    expect(form?.hasAttribute("hidden")).toBe(true);
    expect(form?.getAttribute("action")).toBe("/api/community/join");
    expect(form?.getAttribute("method")).toBe("post");
    expect(form?.querySelector('[name="password"]')).toBeNull();
    expect(form?.querySelector('[name="email"]')?.hasAttribute("readonly")).toBe(true);
    for (const name of [
      "first_name",
      "last_name",
      "email",
      "company",
      "website_url",
      "place_type",
      "colorado_region",
      "us_state",
      "country",
      "role",
      "newsletter_opt_in",
      "join_slack",
      "linkedin_url",
      "consent_code_of_conduct",
      "consent_terms",
      "consent_privacy",
    ]) {
      expect(form?.querySelector(`[name="${name}"]`), `missing field ${name}`).not.toBeNull();
    }

    expect(hero.querySelector("h1")?.textContent?.trim().length).toBeGreaterThan(0);
    const lede = hero.querySelector(".lede")?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    expect(lede).toMatch(/peers/i);
    expect(lede).toMatch(/help each other/i);
    expect(lede).toMatch(/capital.*mentors.*resources/i);

    const pills = [...hero.querySelectorAll("[data-hero-proof] .hero__pill")].map((el) => el.textContent?.trim());
    expect(pills).toEqual(["Founded in 2014", "13,000+ Startupers", "7 Colorado Regions"]);
    expect(hero.querySelectorAll("img")).toHaveLength(0);

    const guestBeats = [...(guestGate?.querySelectorAll(".cj__beats li") ?? [])].map((el) => el.textContent?.trim());
    expect(guestBeats).toHaveLength(3);
    const foundersNote = guestGate?.querySelector("[data-join-founders-note]");
    expect(foundersNote).not.toBeNull();
    expect(foundersNote?.querySelector('a[href="/founders/"]')).not.toBeNull();
    expect(foundersNote?.querySelector('a[href="/colympus/"]')).not.toBeNull();
    expect(foundersNote?.textContent?.replace(/\s+/g, " ")).toContain("Guildalf, a Hero Agent");

    const successPanel = hero.querySelector<HTMLElement>("[data-join-success]");
    expect(successPanel?.hasAttribute("hidden")).toBe(true);
    expect(successPanel?.querySelector('a[href="/account/#preferences"]')).not.toBeNull();
    expect(successPanel?.querySelector('a[href="/account/#profile"]')).not.toBeNull();
    expect(successPanel?.querySelector('a[href="/account/#quests"]')).not.toBeNull();
    const nextSteps = successPanel?.querySelector("[data-join-next-steps]");
    expect(nextSteps).not.toBeNull();
    expect(nextSteps?.querySelector('a[href="/regions/"]')).not.toBeNull();
    expect(nextSteps?.querySelector('a[href="/resources/"]')).not.toBeNull();
    expect(nextSteps?.querySelector('a[href="/perks/"]')).not.toBeNull();
    expect(nextSteps?.querySelector('a[href="/founders/"]')).not.toBeNull();
    expect(nextSteps?.textContent?.replace(/\s+/g, " ")).toContain("Guildalf, a Hero Agent");

    const dialog = hero.querySelector("#npc-quest-dialog-home-hero");
    expect(dialog).not.toBeNull();
    expect(dialog?.querySelector(".npc-parchment__badge")?.textContent?.trim().length).toBeGreaterThan(0);
    expect(dialog?.querySelector(".npc-parchment__title")?.textContent?.trim().length).toBeGreaterThan(0);
    expect(dialog?.querySelector(".npc-parchment__giver")?.textContent?.trim()).toBe("Gameia · Hero Agent");
    expect(dialog?.querySelector(".npc-parchment__dialogue")?.textContent?.trim().length).toBeGreaterThan(0);
    expect(form?.querySelector("[data-join-verified-banner]")).toBeNull();
    expect(form?.querySelector("#cj-website-hint")).toBeNull();
    expect(form?.textContent).not.toContain("Optional. Stored as text only.");
    expect(
      [...(form?.querySelectorAll('#cj-place-type option') ?? [])].slice(1).map((o) => o.textContent?.trim()),
    ).toEqual(["Colorado", "National", "International"]);
    expect(form?.querySelector('label[for="cj-colorado-region"]')?.textContent?.replaceAll("*", "").trim()).toBe("Region");
    expect(form?.querySelector('label[for="cj-us-state"]')?.textContent?.replaceAll("*", "").trim()).toBe("State");
    expect(form?.querySelector('label[for="cj-country"]')?.textContent?.replaceAll("*", "").trim()).toBe("Country");
    expect(
      [...(form?.querySelectorAll('#cj-role option') ?? [])].slice(1).map((o) => o.textContent?.trim()),
    ).toEqual([
      "Founder - Building a startup",
      "Operator - Employee at a startup",
      "Investor - Investing in startups",
      "Service Provider - Providing services to startups",
      "Supporter - Supporting the startup ecosystem and community",
      "Student - Learning about startups",
      "Other",
    ]);
    expect(form?.querySelector('button[type="submit"]')?.textContent?.trim().length).toBeGreaterThan(0);

    const actions = hero.querySelector(".hero__actions");
    expect(actions).not.toBeNull();
    const gold = [...hero.querySelectorAll(".btn--gold")];
    // Hero CTA, guest gate Create Community Account, unverified gate Verify, and verified form submit.
    expect(gold).toHaveLength(4);
    expect(actions?.contains(gold[0]!)).toBe(true);
    expect(gold[0]?.hasAttribute("data-hero-quest-open")).toBe(true);
    expect(gold[0]?.textContent?.trim()).toBe("Join Colorado Startups");
    expect(guestGate?.contains(gold[1]!)).toBe(true);
    expect(unverifiedGate?.contains(gold[2]!)).toBe(true);
    expect(form?.contains(gold[3]!)).toBe(true);

    const linkTexts = [...hero.querySelectorAll(".hero__actions a")].map((a) => a.textContent?.trim());
    expect(linkTexts).toEqual(["Join Colorado Startups"]);
    expect(hero.textContent).not.toContain("Join the LinkedIn Group");
    expect(hero.querySelector('.hero__actions a[href="/colympus/"]')).toBeNull();
  });
});
