// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { hydrateBoardRatings } from "../../../src/lib/leaderboard/hydrate-ratings";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("hydrateBoardRatings", () => {
  it("keeps sibling per-entry rate links intact for public-tier and gated responses", async () => {
    document.body.innerHTML = `
      <div class="karma-slot">
        <div data-startup-rating-slot="acme"></div>
        <a class="rate-link" href="/leaderboard/rate/?target=acme">Rate Karma</a>
      </div>
      <div class="karma-slot">
        <div data-startup-rating-slot="beta"></div>
        <a class="rate-link" href="/leaderboard/rate/?target=beta">Rate Karma</a>
      </div>`;

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          entries: [{ target_id: "acme", tier: { id: "top", label: "Top tier" } }],
          gated_target_ids: ["beta"],
        }),
      }),
    );

    hydrateBoardRatings({
      endpoint: "/api/startup-ratings",
      slotAttr: "startup-rating-slot",
      tierDatasetKey: "startupTier",
    });

    await vi.waitFor(() => {
      expect(document.querySelector('[data-startup-rating-slot="acme"]')?.textContent).toContain("Top tier");
      expect(document.querySelector('[data-startup-rating-slot="beta"]')?.textContent).toContain("verified members");
    });

    expect(document.querySelector('a[href="/leaderboard/rate/?target=acme"]')).not.toBeNull();
    expect(document.querySelector('a[href="/leaderboard/rate/?target=beta"]')).not.toBeNull();
  });

  it("enables Karma sort and orders N >= 5 entries descending by bayesian_score while preserving alpha restore and hidden state", async () => {
    document.body.innerHTML = `
      <div data-karma-sort-controls>
        <button type="button" class="filter-pill filter-pill--on" data-sort-mode="alpha" aria-pressed="true">A to Z</button>
        <button type="button" class="filter-pill" data-sort-mode="karma" aria-pressed="false" disabled>World Impact Karma (N >= 5)</button>
        <span data-karma-sort-status></span>
      </div>
      <div class="board">
        <article class="card" data-id="alpha"><div data-startup-rating-slot="alpha"></div></article>
        <article class="card" data-id="beta" hidden><div data-startup-rating-slot="beta"></div></article>
        <article class="card" data-id="gamma"><div data-startup-rating-slot="gamma"></div></article>
        <article class="card" data-id="delta"><div data-startup-rating-slot="delta"></div></article>
      </div>`;

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          entries: [
            { target_id: "alpha", ratings_count: 4, bayesian_score: 4.9, tier: { id: "peak-backer", label: "Peak" } },
            { target_id: "beta", ratings_count: 6, bayesian_score: 4.2, tier: { id: "basecamp-ally", label: "Ally" } },
            { target_id: "delta", ratings_count: 8, bayesian_score: 4.7, tier: { id: "peak-backer", label: "Peak" } },
          ],
        }),
      }),
    );

    await hydrateBoardRatings({
      endpoint: "/api/startup-ratings",
      slotAttr: "startup-rating-slot",
      tierDatasetKey: "startupTier",
      sortContainerSelector: ".board",
      sortItemSelector: "article.card",
      sortControlsSelector: "[data-karma-sort-controls]",
    });

    const ids = () => [...document.querySelectorAll<HTMLElement>(".board article.card")].map((el) => el.dataset.id);
    const karmaBtn = document.querySelector<HTMLButtonElement>('[data-sort-mode="karma"]')!;
    const alphaBtn = document.querySelector<HTMLButtonElement>('[data-sort-mode="alpha"]')!;
    const status = document.querySelector<HTMLElement>("[data-karma-sort-status]")!;

    expect(karmaBtn.disabled).toBe(false);
    expect(karmaBtn.getAttribute("aria-pressed")).toBe("true");
    // delta (4.7, N=8), beta (4.2, N=6), then unqualified alpha & gamma in original order
    expect(ids()).toEqual(["delta", "beta", "alpha", "gamma"]);
    expect(document.querySelector<HTMLElement>('[data-id="beta"]')?.hidden).toBe(true);
    expect(status.textContent).toContain("2 entries with 5+ verified ratings");

    alphaBtn.click();
    expect(ids()).toEqual(["alpha", "beta", "gamma", "delta"]);
    expect(alphaBtn.getAttribute("aria-pressed")).toBe("true");

    karmaBtn.click();
    expect(ids()).toEqual(["delta", "beta", "alpha", "gamma"]);
  });

  it("keeps Karma sort button disabled and order unchanged when no entry reaches N >= 5", async () => {
    document.body.innerHTML = `
      <div data-karma-sort-controls>
        <button type="button" class="filter-pill filter-pill--on" data-sort-mode="alpha" aria-pressed="true">A to Z</button>
        <button type="button" class="filter-pill" data-sort-mode="karma" aria-pressed="false" disabled>World Impact Karma (N >= 5)</button>
      </div>
      <div class="board">
        <article class="card" data-id="alpha"><div data-startup-rating-slot="alpha"></div></article>
        <article class="card" data-id="beta"><div data-startup-rating-slot="beta"></div></article>
      </div>`;

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          entries: [{ target_id: "beta", ratings_count: 4, bayesian_score: 4.8 }],
        }),
      }),
    );

    await hydrateBoardRatings({
      endpoint: "/api/startup-ratings",
      slotAttr: "startup-rating-slot",
      tierDatasetKey: "startupTier",
      sortContainerSelector: ".board",
      sortItemSelector: "article.card",
      sortControlsSelector: "[data-karma-sort-controls]",
    });

    const ids = [...document.querySelectorAll<HTMLElement>(".board article.card")].map((el) => el.dataset.id);
    expect(ids).toEqual(["alpha", "beta"]);
    expect(document.querySelector<HTMLButtonElement>('[data-sort-mode="karma"]')!.disabled).toBe(true);
  });
});
