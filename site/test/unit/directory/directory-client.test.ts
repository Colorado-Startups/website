// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { initStartupersDirectory } from "../../../src/components/directory/directory.client";

afterEach(() => {
  document.body.innerHTML = "";
  document.cookie = "cs_logged_in=; Max-Age=0; path=/";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("initStartupersDirectory role labels", () => {
  it("renders DESCRIBES_CHOICES labels instead of raw role slugs and matches label search", async () => {
    document.cookie = "cs_logged_in=1; path=/";
    const regionLabels = JSON.stringify({ "photon-mountain": "Photon Mountain" });
    const roleLabels = JSON.stringify({ "looking-for-cofounder": "Looking for a co-founder" });
    document.body.innerHTML = `<div data-directory-page data-region-labels='${regionLabels}' data-role-labels='${roleLabels}'>
      <div data-dir-guest></div>
      <div data-dir-unverified hidden></div>
      <div data-dir-app hidden>
        <p data-dir-status hidden></p>
        <input type="search" data-dir-search />
        <select data-dir-region><option value="all">All</option></select>
        <select data-dir-role><option value="all">All</option></select>
        <select data-dir-badge><option value="all">All</option></select>
        <p data-dir-count></p>
        <div data-dir-grid></div>
      </div>
    </div>`;

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            members: [
              {
                display_name: "Sam Builder",
                company: "Peak Lab",
                role: "looking-for-cofounder",
                region: "photon-mountain",
                bio: "Hardware engineer",
                website_url: null,
                linkedin_url: null,
                joined_at: "2026-12-24T00:00:00.000Z",
                badges: [],
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    initStartupersDirectory();
    await vi.waitFor(() => {
      const grid = document.querySelector("[data-dir-grid]");
      expect(grid?.textContent).toContain("Looking for a co-founder");
    });
    const grid = document.querySelector("[data-dir-grid]")!;
    expect(grid.textContent).not.toContain("looking-for-cofounder");
    expect(grid.textContent).toContain("Photon Mountain");

    const search = document.querySelector<HTMLInputElement>("[data-dir-search]")!;
    search.value = "co-founder";
    search.dispatchEvent(new Event("input"));
    expect(document.querySelector("[data-dir-count]")?.textContent).toBe("1 member shown");
  });
});
