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

  it("toggles mobile filters, updates active count and clear button, and shows back link past 4 members", async () => {
    document.cookie = "cs_logged_in=1; path=/";
    const members = Array.from({ length: 5 }, (_, i) => ({
      display_name: `Member ${i + 1}`,
      company: "Peak Lab",
      role: i === 0 ? "founder" : "investor",
      region: i === 0 ? "photon-mountain" : "fluxon-ridge",
      bio: "Colorado builder",
      website_url: null,
      linkedin_url: null,
      joined_at: "2026-12-24T00:00:00.000Z",
      badges: [],
    }));
    document.body.innerHTML = `<div data-directory-page data-region-labels='{}' data-role-labels='{}'>
      <div data-dir-guest></div>
      <div data-dir-unverified hidden></div>
      <div data-dir-app hidden>
        <p data-dir-status hidden></p>
        <div id="dir-filters" data-dir-filters>
          <input type="search" data-dir-search />
          <button type="button" data-dir-filter-toggle aria-expanded="false" aria-controls="dir-more-filters">Filters</button>
          <div id="dir-more-filters" data-dir-more-filters>
            <select data-dir-region>
              <option value="all">All</option>
              <option value="photon-mountain">Photon Mountain</option>
              <option value="fluxon-ridge">Fluxon Ridge</option>
            </select>
            <select data-dir-role>
              <option value="all">All</option>
              <option value="founder">Founder</option>
              <option value="investor">Investor</option>
            </select>
            <select data-dir-badge><option value="all">All</option></select>
          </div>
        </div>
        <p data-dir-count></p>
        <button type="button" data-dir-clear hidden>Clear filters</button>
        <div data-dir-grid></div>
        <p data-dir-back hidden><a href="#dir-filters-top">Back to filters</a></p>
      </div>
    </div>`;

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ members }), { status: 200, headers: { "Content-Type": "application/json" } })),
    );

    initStartupersDirectory();
    await vi.waitFor(() => {
      expect(document.querySelector("[data-dir-count]")?.textContent).toBe("5 members shown");
    });

    const filters = document.querySelector<HTMLElement>("[data-dir-filters]")!;
    const toggle = document.querySelector<HTMLButtonElement>("[data-dir-filter-toggle]")!;
    const clear = document.querySelector<HTMLButtonElement>("[data-dir-clear]")!;
    const back = document.querySelector<HTMLElement>("[data-dir-back]")!;
    const region = document.querySelector<HTMLSelectElement>("[data-dir-region]")!;
    const role = document.querySelector<HTMLSelectElement>("[data-dir-role]")!;

    expect(back.hidden).toBe(false);
    expect(clear.hidden).toBe(true);
    expect(toggle.textContent).toBe("Filters");

    toggle.click();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(filters.dataset.filtersOpen).toBe("true");

    toggle.click();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(filters.dataset.filtersOpen).toBeUndefined();

    region.value = "photon-mountain";
    region.dispatchEvent(new Event("change"));
    role.value = "founder";
    role.dispatchEvent(new Event("change"));
    expect(toggle.textContent).toBe("Filters (2)");
    expect(clear.hidden).toBe(false);
    expect(document.querySelector("[data-dir-count]")?.textContent).toBe("1 member shown");
    expect(back.hidden).toBe(true);

    clear.click();
    expect(region.value).toBe("all");
    expect(role.value).toBe("all");
    expect(toggle.textContent).toBe("Filters");
    expect(clear.hidden).toBe(true);
    expect(document.querySelector("[data-dir-count]")?.textContent).toBe("5 members shown");
    expect(back.hidden).toBe(false);
  });

  it("matches legacy investor and investor-interested slugs under the investor-active filter", async () => {
    document.cookie = "cs_logged_in=1; path=/";
    const roleLabels = JSON.stringify({
      "investor-active": "Investor - Investing in startups",
      "investor-interested": "Investor - Investing in startups",
      investor: "Investor - Investing in startups",
    });
    document.body.innerHTML = `<div data-directory-page data-region-labels='{}' data-role-labels='${roleLabels}'>
      <div data-dir-guest></div>
      <div data-dir-unverified hidden></div>
      <div data-dir-app hidden>
        <p data-dir-status hidden></p>
        <input type="search" data-dir-search />
        <select data-dir-region><option value="all">All</option></select>
        <select data-dir-role>
          <option value="all">All</option>
          <option value="investor-active">Investor - Investing in startups</option>
          <option value="founder">Founder - Building a startup</option>
        </select>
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
              { display_name: "Active Inv", company: null, role: "investor-active", region: "photon-mountain", bio: null, website_url: null, linkedin_url: null, joined_at: "2026-12-24T00:00:00.000Z", badges: [] },
              { display_name: "Interested Inv", company: null, role: "investor-interested", region: "photon-mountain", bio: null, website_url: null, linkedin_url: null, joined_at: "2026-12-24T00:00:00.000Z", badges: [] },
              { display_name: "Legacy Inv", company: null, role: "investor", region: "photon-mountain", bio: null, website_url: null, linkedin_url: null, joined_at: "2026-12-24T00:00:00.000Z", badges: [] },
              { display_name: "Solo Founder", company: null, role: "founder", region: "photon-mountain", bio: null, website_url: null, linkedin_url: null, joined_at: "2026-12-24T00:00:00.000Z", badges: [] },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    initStartupersDirectory();
    await vi.waitFor(() => {
      expect(document.querySelector("[data-dir-count]")?.textContent).toBe("4 members shown");
    });

    const roleSelect = document.querySelector<HTMLSelectElement>("[data-dir-role]")!;
    roleSelect.value = "investor-active";
    roleSelect.dispatchEvent(new Event("change"));
    expect(document.querySelector("[data-dir-count]")?.textContent).toBe("3 members shown");
    const text = document.querySelector("[data-dir-grid]")?.textContent ?? "";
    expect(text).toContain("Active Inv");
    expect(text).toContain("Interested Inv");
    expect(text).toContain("Legacy Inv");
    expect(text).not.toContain("Solo Founder");
  });
});
