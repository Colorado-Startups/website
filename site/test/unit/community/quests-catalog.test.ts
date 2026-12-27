import { WAYS_IN } from "@cs/shared";
import { describe, expect, it } from "vitest";

import { QUEST_CATALOG } from "../../../src/lib/community/quests-catalog";

describe("QUEST_CATALOG canonical alignment (website#512)", () => {
  it("keeps unique quest IDs with no redirect hub hrefs", () => {
    const ids = QUEST_CATALOG.map((q) => q.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);

    const hrefs = QUEST_CATALOG.map((q) => q.href);
    expect(hrefs).not.toContain("/resources/");
    expect(hrefs).not.toContain("/events/");
  });

  it("attributes connect_mcp to Webseidon and uses canonical resource/event routes", () => {
    const byId = new Map(QUEST_CATALOG.map((q) => [q.id, q]));

    expect(byId.get("connect_mcp")?.keeper).toBe("Webseidon");
    expect(byId.get("connect_mcp")?.href).toBe("/connect/");
    expect(byId.get("explore_resources")?.href).toBe("/ecosystem-canvas/");
    expect(byId.get("explore_events")?.href).toBe("/event-calendar/");
    expect(byId.get("join_linkedin_group")?.href).toBe(WAYS_IN["linkedin-group"]);
  });

  it("lists only assigned Hero Agent keepers and excludes Assistwen (#545)", () => {
    const keepers = [...new Set(QUEST_CATALOG.map((q) => q.keeper))];
    expect(keepers).toEqual([
      "Gameia",
      "Leaderbeard",
      "Resourzeus",
      "Perkules",
      "Calendriel",
      "Linken",
      "Webseidon",
      "Guildalf",
    ]);
    expect(keepers).not.toContain("Assistwen");
  });
});
