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
});
