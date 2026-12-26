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

  it("contains zero <img> tags so the Colorado map relief stays first", () => {
    expect(hero.querySelectorAll("img")).toHaveLength(0);
  });

  it("keeps data-region-clip off index.html and avoids autoplay", () => {
    expect(html).not.toContain("data-region-clip");
    const video = hero.querySelector("video");
    expect(video).not.toBeNull();
    expect(video?.getAttribute("preload")).toBe("none");
    expect(video?.hasAttribute("autoplay")).toBe(false);
    expect(video?.getAttribute("aria-hidden")).toBe("true");
  });

  it("renders the full-size 3D Gameia Join Community Quest with Hero Agent nameplate and no disclaimer under the CTA", () => {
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
    expect(npc?.querySelector(".npc-stage__hint")?.textContent?.trim()).toBe("Quest: Join Colorado Startups");
    const dialogDisclosure = npc?.querySelector(".npc-parchment__disclosure")?.textContent?.trim() ?? "";
    expect(dialogDisclosure).toBe("Gameia is a Hero Agent.");
    expect(dialogDisclosure).not.toContain("AI agent");
    expect(dialogDisclosure).not.toContain("People moderate");

    const form = hero.querySelector<HTMLFormElement>("form[data-community-join-form]");
    expect(form).not.toBeNull();
    expect(form?.getAttribute("action")).toBe("/api/community/join");
    expect(form?.getAttribute("method")).toBe("post");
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

    expect(hero.querySelector("h1")?.textContent?.trim()).toBe("Colorado Startups");
    expect(hero.querySelector(".lede")?.textContent?.trim()).toBe("Connect with the startup community in Colorado");

    const dialog = hero.querySelector("#npc-quest-dialog-home-hero");
    expect(dialog).not.toBeNull();
    expect(dialog?.querySelector(".npc-parchment__badge")?.textContent?.trim()).toBe("Starter Quest");
    expect(dialog?.querySelector(".npc-parchment__title")?.textContent?.trim()).toBe("Join Colorado Startups");
    expect(dialog?.querySelector(".npc-parchment__giver")?.textContent?.trim()).toBe("Gameia · Hero Agent");
    expect(dialog?.querySelector(".npc-parchment__dialogue")?.textContent).toContain(
      "Tell me who you are and where you're building. I'll plug you into your region, the newsletter, and Slack.",
    );
    expect(form?.querySelector('button[type="submit"]')?.textContent?.trim()).toBe("Accept Quest & Join");

    const actions = hero.querySelector(".hero__actions");
    expect(actions).not.toBeNull();
    const gold = [...hero.querySelectorAll(".btn--gold")];
    // One gold CTA in hero actions, plus one gold submit button inside Gameia's quest dialog.
    expect(gold).toHaveLength(2);
    expect(actions?.contains(gold[0]!)).toBe(true);
    expect(gold[0]?.hasAttribute("data-hero-quest-open")).toBe(true);
    expect(gold[0]?.textContent?.trim()).toBe("Join Colorado Startups");
    expect(form?.contains(gold[1]!)).toBe(true);

    const linkTexts = [...hero.querySelectorAll(".hero__actions a")].map((a) => a.textContent?.trim());
    expect(linkTexts).toEqual(["Join Colorado Startups"]);
    expect(hero.textContent).not.toContain("Join the LinkedIn Group");
    expect(hero.querySelector('.hero__actions a[href="/colympus/"]')).toBeNull();
  });
});
