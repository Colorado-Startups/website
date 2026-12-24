import { describe, expect, it } from "vitest";

import perks from "../../../../data/perks/open-perks.json";
import {
  formatCapPlus,
  parsePerkView,
  PERK_VIEW_CATEGORIES,
  perkViewForCategory,
  summarizePerkViews,
} from "../../../src/lib/perks/perk-views";

describe("perk-views split helper", () => {
  it("maps every category to perks or programs cleanly", () => {
    for (const c of PERK_VIEW_CATEGORIES.perks) {
      expect(perkViewForCategory(c)).toBe("perks");
    }
    for (const c of PERK_VIEW_CATEGORIES.programs) {
      expect(perkViewForCategory(c)).toBe("programs");
    }
  });

  it("parses URL view query values safely", () => {
    expect(parsePerkView("perks")).toBe("perks");
    expect(parsePerkView("programs")).toBe("programs");
    expect(parsePerkView("all")).toBe("all");
    expect(parsePerkView("unknown")).toBe("all");
    expect(parsePerkView(null)).toBe("all");
    expect(parsePerkView(undefined)).toBe("all");
  });

  it("formats cap totals using floored K+/M+ suffixes", () => {
    expect(formatCapPlus(1_891_000)).toBe("$1.8M+");
    expect(formatCapPlus(551_700)).toBe("$550K+");
    expect(formatCapPlus(12_345)).toBe("$10K+");
    expect(formatCapPlus(9_500)).toBe("$9,500");
  });

  it("partitions data/perks/open-perks.json into 12 Startup Perks and 35 Credit Programs", () => {
    const summary = summarizePerkViews(perks);
    expect(summary.total).toBe(47);
    expect(summary.perksCount).toBe(12);
    expect(summary.programsCount).toBe(35);
    expect(summary.perksCount + summary.programsCount).toBe(summary.total);
    expect(summary.perksCap).toBe(551_700);
    expect(summary.perksCapLabel).toBe("$550K+");
    expect(summary.programsCap).toBe(1_891_000);
    expect(summary.programsCapLabel).toBe("$1.8M+");
  });
});
