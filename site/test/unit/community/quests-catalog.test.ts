import { WAYS_IN } from "@cs/shared";
import { describe, expect, it } from "vitest";

import questsCatalogJson from "../../../../data/quests.json";
import { HOME_QUEST_BAND_IDS } from "../../../src/components/home/home-quest-bands";
import { KARMA_QUESTS } from "../../../src/components/home/leaderbeard-karma";
import {
  GUEST_QUESTS_STORAGE_KEY,
  GUEST_SYNCABLE_QUEST_IDS,
} from "../../../src/lib/community/guest-quests";
import {
  FOUNDERS_GUILD_QUEST,
  GENERAL_QUESTS,
  getQuestById,
  isSyncableQuestId,
  isValidQuestId,
  QUEST_CATALOG,
  QUEST_STORAGE_KEY,
  SITE_QUEST_SCHEMA_ID,
  VALID_QUEST_IDS as CATALOG_VALID_QUEST_IDS,
  validateSiteQuestCatalogData,
} from "../../../src/lib/community/quests-catalog";
import { VALID_QUEST_IDS } from "../../../worker/lib/auth";
import { KARMA_QUEST_BY_TARGET } from "../../../worker/routes/fan-rate";

const EXPECTED_QUEST_IDS = [
  "join_community",
  "explore_regions",
  "explore_map",
  "explore_leaderboards",
  "explore_resources",
  "explore_perks",
  "explore_credit_programs",
  "explore_events",
  "join_linkedin_group",
  "connect_mcp",
  "claim_certification",
  "claim_profile",
  "karma_startups",
  "karma_investors",
  "karma_angel_investors",
  "karma_sponsors",
  "karma_mentors",
  "karma_contributors",
  "karma_economic_development",
  "founders_guild_apply",
] as const;

describe("data/quests.json single declarative catalog (WEB-3A / CK-2)", () => {
  it("matches CK-2 schema metadata and preserves all 20 existing quest IDs (19 general + founders_guild_apply)", () => {
    expect(questsCatalogJson.schema).toBe(SITE_QUEST_SCHEMA_ID);
    expect(questsCatalogJson.version).toBe(1);
    expect(questsCatalogJson.storageKey).toBe("cs_guest_quests_v1");
    expect(QUEST_STORAGE_KEY).toBe("cs_guest_quests_v1");
    expect(GUEST_QUESTS_STORAGE_KEY).toBe("cs_guest_quests_v1");

    const jsonIds = questsCatalogJson.quests.map((q) => q.id);
    expect(jsonIds).toEqual([...EXPECTED_QUEST_IDS]);
    expect(GENERAL_QUESTS).toHaveLength(19);
    expect(FOUNDERS_GUILD_QUEST.id).toBe("founders_guild_apply");
    expect(FOUNDERS_GUILD_QUEST.optional).toBe(true);
    expect(QUEST_CATALOG).toHaveLength(20);
  });

  it("maintains strict parity across data/quests.json, QUEST_CATALOG, guest sync, worker auth, karma, and home bands", () => {
    const jsonIds = questsCatalogJson.quests.map((q) => q.id);
    expect([...CATALOG_VALID_QUEST_IDS]).toEqual(jsonIds);
    expect([...GUEST_SYNCABLE_QUEST_IDS]).toEqual(jsonIds);
    expect([...VALID_QUEST_IDS]).toEqual(jsonIds);

    expect(isValidQuestId("karma_angel_investors")).toBe(true);
    expect(isValidQuestId("not_a_real_quest")).toBe(false);
    expect(isSyncableQuestId("founders_guild_apply")).toBe(true);
    expect(getQuestById("connect_mcp")?.keeperSlug).toBe("webseidon");

    for (const karmaQuest of KARMA_QUESTS) {
      expect(isValidQuestId(karmaQuest.id), karmaQuest.id).toBe(true);
    }
    for (const bandId of HOME_QUEST_BAND_IDS) {
      expect(isValidQuestId(bandId), bandId).toBe(true);
    }
    for (const questId of Object.values(KARMA_QUEST_BY_TARGET)) {
      expect(isValidQuestId(questId), questId).toBe(true);
    }
  });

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

  it("rejects invalid catalog records in validateSiteQuestCatalogData", () => {
    const baseQuest = questsCatalogJson.quests[0]!;
    expect(validateSiteQuestCatalogData(null).ok).toBe(false);
    expect(validateSiteQuestCatalogData(JSON.parse('{"__proto__":{"polluted":true}}')).ok).toBe(false);
    expect(
      validateSiteQuestCatalogData({
        schema: SITE_QUEST_SCHEMA_ID,
        version: 1,
        quests: [baseQuest, { ...baseQuest }],
      }).ok,
    ).toBe(false);
    expect(
      validateSiteQuestCatalogData({
        schema: SITE_QUEST_SCHEMA_ID,
        version: 1,
        quests: [{ ...baseQuest, href: "javascript:alert(1)" }],
      }).ok,
    ).toBe(false);
    expect(
      validateSiteQuestCatalogData({
        schema: SITE_QUEST_SCHEMA_ID,
        version: 1,
        quests: [{ ...baseQuest, href: `https://${"u"}:${"p"}@example.org/` }],
      }).ok,
    ).toBe(false);
    const cyclic = { schema: SITE_QUEST_SCHEMA_ID, version: 1, quests: [{ ...baseQuest } as Record<string, unknown>] };
    cyclic.quests[0]!.self = cyclic;
    expect(validateSiteQuestCatalogData(cyclic).ok).toBe(false);
    expect(
      validateSiteQuestCatalogData({
        schema: SITE_QUEST_SCHEMA_ID,
        version: 1,
        quests: [{ ...baseQuest, verification: "invalid_mode" }],
      }).ok,
    ).toBe(false);
  });
});
