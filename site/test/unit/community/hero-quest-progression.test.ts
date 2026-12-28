// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { initCommunityJoinForm } from "../../../src/components/community/join-community.client";
import { markSessionQuestsCompleted, resetSessionClientCache } from "../../../src/lib/auth/session-client";
import { MAIN_QUESTS } from "../../../src/lib/community/quests-catalog";

const HERO_FIXTURE = `
<section class="hero" id="join">
  <a class="btn btn--gold btn--lg" href="/join/slack/" data-hero-quest-open aria-haspopup="dialog" aria-controls="npc-quest-dialog-home-hero">Join Colorado Startups</a>
  <div data-character-npc="gameia" data-npc-instance="home-hero">
    <a href="/join/slack/" data-npc-open><span class="npc-stage__hint">Starter Quest: Join Startupers</span></a>
    <dialog id="npc-quest-dialog-home-hero" hidden>
      <p class="npc-parchment__badge">Starter Quest</p>
      <p class="npc-parchment__title">Welcome, Startuper</p>
      <p class="npc-parchment__dialogue">Original dialogue</p>
      <div data-community-join>
        <div data-join-guest-gate></div>
        <div data-join-unverified-gate hidden></div>
        <form data-community-join-form action="/api/community/join" hidden>
          <input name="email" type="email" />
          <input name="first_name" type="text" />
          <input name="last_name" type="text" />
          <select name="place_type" data-place-type>
            <option value="">Choose</option>
            <option value="colorado">Colorado</option>
          </select>
          <div data-place-wrap="colorado" hidden>
            <select name="colorado_region" data-place-co></select>
          </div>
          <select name="role"><option value="">Choose</option><option value="founder">Founder</option></select>
          <input name="newsletter_opt_in" type="checkbox" />
          <input name="join_slack" type="checkbox" data-join-slack />
          <input name="linkedin_url" type="text" data-linkedin-field />
          <button type="submit" data-join-submit>Accept Quest &amp; Join</button>
        </form>
        <div data-hero-quest-brief hidden></div>
        <div data-join-success hidden></div>
      </div>
    </dialog>
  </div>
</section>`;

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("Hero quest progression hydration", () => {
  let cleanup: (() => void) | null = null;

  beforeEach(() => {
    document.body.innerHTML = HERO_FIXTURE;
    document.cookie = "cs_logged_in=; Path=/; Max-Age=0";
    resetSessionClientCache();
  });

  afterEach(() => {
    cleanup?.();
    cleanup = null;
    vi.restoreAllMocks();
    resetSessionClientCache();
  });

  it("keeps Starter Quest 1 defaults and makes 0 fetches for anonymous visitors", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    cleanup = initCommunityJoinForm(document);
    await flush();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(document.querySelector("[data-hero-quest-open]")?.textContent?.trim()).toBe("Join Colorado Startups");
    expect(document.querySelector(".npc-stage__hint")?.textContent?.trim()).toBe("Starter Quest: Join Startupers");
    expect(document.querySelector<HTMLElement>("[data-join-guest-gate]")?.hidden).toBe(false);
  });

  it("shows Complete Onboarding for verified member whose profile is incomplete", async () => {
    document.cookie = "cs_logged_in=1; Path=/";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return new Response(
          JSON.stringify({ member: { email: "new@example.org", email_verified: true } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/quests/list") {
        return new Response(
          JSON.stringify({
            quests: [{ quest_id: "join_community", completed: true, completed_at: "2026-12-28T00:00:00Z" }],
            completed_count: 1,
            total_count: 21,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/account/preferences") {
        return new Response(JSON.stringify({ preferences: { newsletter_opt_in: false } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`unexpected: ${url}`);
    });

    cleanup = initCommunityJoinForm(document);
    await flush();
    await flush();

    const cta = document.querySelector<HTMLAnchorElement>("[data-hero-quest-open]")!;
    expect(cta.textContent?.trim()).toBe("Complete Onboarding");
    expect(cta.dataset.heroQuestMode).toBeUndefined();
    expect(document.querySelector(".npc-stage__hint")?.textContent?.trim()).toBe("Next Quest: Complete Onboarding");
    expect(document.querySelector<HTMLElement>("[data-community-join-form]")?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>("[data-join-guest-gate]")?.hidden).toBe(true);
    expect(document.querySelector(".npc-parchment__dialogue")?.textContent).toContain("Membership Badge is unlocked!");
    expect(document.querySelector(".npc-parchment__dialogue")?.textContent).toContain("Pick your place");
    expect(document.querySelector("[data-join-verified-banner]")).toBeNull();

    // Live transition when complete_profile finishes.
    markSessionQuestsCompleted(["complete_profile"]);
    expect(cta.textContent?.trim()).toBe("Connect Your AI");
    expect(cta.getAttribute("href")).toBe("/connect/");
    expect(cta.dataset.heroQuestMode).toBe("navigate");
    expect(document.querySelector(".npc-stage__hint")?.textContent?.trim()).toBe("Main Quest 3: Connect Your AI");
  });

  it("shows Champion state once all 10 Main Quests are complete", async () => {
    document.cookie = "cs_logged_in=1; Path=/";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return new Response(
          JSON.stringify({ member: { email: "champ@example.org", email_verified: true } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/quests/list") {
        return new Response(
          JSON.stringify({
            quests: MAIN_QUESTS.map((q) => ({
              quest_id: q.id,
              completed: true,
              completed_at: "2026-12-28T00:00:00Z",
            })),
            completed_count: 10,
            total_count: 21,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`unexpected: ${url}`);
    });

    cleanup = initCommunityJoinForm(document);
    await flush();
    await flush();

    const cta = document.querySelector<HTMLAnchorElement>("[data-hero-quest-open]")!;
    expect(cta.textContent?.trim()).toBe("View Your Quests");
    expect(cta.getAttribute("href")).toBe("/account/#quests");
    expect(document.querySelector(".npc-stage__hint")?.textContent?.trim()).toBe("Champion: Explore Side Quests");
    expect(document.querySelector<HTMLElement>("[data-hero-quest-brief]")?.hidden).toBe(false);
  });

  it("reverts Hero CTA and Gameia plate to guest defaults on 401", async () => {
    document.cookie = "cs_logged_in=1; Path=/";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }),
    );

    cleanup = initCommunityJoinForm(document);
    await flush();
    await flush();

    const cta = document.querySelector<HTMLAnchorElement>("[data-hero-quest-open]")!;
    expect(cta.textContent?.trim()).toBe("Join Colorado Startups");
    expect(document.querySelector(".npc-stage__hint")?.textContent?.trim()).toBe("Starter Quest: Join Startupers");
    expect(document.querySelector<HTMLElement>("[data-join-guest-gate]")?.hidden).toBe(false);
  });

  it("sends keepalive POST /api/quests/complete when clicking a self_report Hero CTA", async () => {
    document.cookie = "cs_logged_in=1; Path=/";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return new Response(
          JSON.stringify({ member: { email: "self@example.org", email_verified: true } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/quests/list") {
        return new Response(
          JSON.stringify({
            quests: [
              { quest_id: "join_community", completed: true, completed_at: "2026-12-28T00:00:00Z" },
              { quest_id: "complete_profile", completed: true, completed_at: "2026-12-28T00:00:00Z" },
            ],
            completed_count: 2,
            total_count: 21,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/quests/complete") {
        return new Response(JSON.stringify({ ok: true, quest_id: "connect_mcp" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`unexpected: ${url}`);
    });

    cleanup = initCommunityJoinForm(document);
    await flush();
    await flush();

    const cta = document.querySelector<HTMLAnchorElement>("[data-hero-quest-open]")!;
    expect(cta.textContent?.trim()).toBe("Connect Your AI");
    expect(cta.dataset.heroQuestMode).toBe("navigate");

    cta.addEventListener("click", (e) => e.preventDefault()); // avoid jsdom nav warning after Hero handler runs
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    cta.dispatchEvent(ev);
    await flush();

    const postCall = fetchSpy.mock.calls.find(([u]) => u === "/api/quests/complete");
    expect(postCall).toBeTruthy();
    expect((postCall?.[1] as RequestInit | undefined)?.keepalive).toBe(true);
    expect(String((postCall?.[1] as RequestInit | undefined)?.body)).toContain("connect_mcp");
    expect(cta.textContent?.trim()).toBe("Explore 7 Regions");
  });

  it("also records self_report Hero CTA on Ctrl/Meta/Shift modified clicks without preventing default", async () => {
    document.cookie = "cs_logged_in=1; Path=/";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return new Response(
          JSON.stringify({ member: { email: "mod@example.org", email_verified: true } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/quests/list") {
        return new Response(
          JSON.stringify({
            quests: [
              { quest_id: "join_community", completed: true, completed_at: "2026-12-28T00:00:00Z" },
              { quest_id: "complete_profile", completed: true, completed_at: "2026-12-28T00:00:00Z" },
            ],
            completed_count: 2,
            total_count: 21,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/quests/complete") {
        return new Response(JSON.stringify({ ok: true, quest_id: "connect_mcp" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`unexpected: ${url}`);
    });

    cleanup = initCommunityJoinForm(document);
    await flush();
    await flush();

    const cta = document.querySelector<HTMLAnchorElement>("[data-hero-quest-open]")!;
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, metaKey: true });
    cta.dispatchEvent(ev);
    await flush();

    expect(ev.defaultPrevented).toBe(false);
    const postCall = fetchSpy.mock.calls.find(([u]) => u === "/api/quests/complete");
    expect(postCall).toBeTruthy();
    expect(String((postCall?.[1] as RequestInit | undefined)?.body)).toContain("connect_mcp");
  });
});
