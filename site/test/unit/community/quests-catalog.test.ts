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
  MAIN_QUESTS,
  QUEST_CATALOG,
  QUEST_STORAGE_KEY,
  resolveActiveHeroQuest,
  SIDE_QUESTS,
  SITE_QUEST_SCHEMA_ID,
  SITE_QUEST_SCHEMA_V1_ID,
  VALID_QUEST_IDS as CATALOG_VALID_QUEST_IDS,
  validateSiteQuestCatalogData,
} from "../../../src/lib/community/quests-catalog";
import { VALID_QUEST_IDS } from "../../../worker/lib/auth";
import { KARMA_QUEST_BY_TARGET } from "../../../worker/routes/fan-rate";

const EXPECTED_QUEST_IDS = [
  "join_community",
  "complete_profile",
  "connect_mcp",
  "explore_regions",
  "explore_resources",
  "explore_perks",
  "explore_events",
  "join_linkedin_group",
  "claim_certification",
  "claim_profile",
  "explore_map",
  "explore_leaderboards",
  "explore_credit_programs",
  "karma_startups",
  "karma_investors",
  "karma_angel_investors",
  "karma_sponsors",
  "karma_mentors",
  "karma_contributors",
  "karma_economic_development",
  "founders_guild_apply",
] as const;

describe("data/quests.json single declarative catalog (site-quests/v2)", () => {
  it("matches v2 schema metadata, splits membership and onboarding, and preserves all 20 prior quest IDs", () => {
    expect(questsCatalogJson.schema).toBe(SITE_QUEST_SCHEMA_ID);
    expect(questsCatalogJson.version).toBe(2);
    expect(questsCatalogJson.storageKey).toBe("cs_guest_quests_v1");
    expect(QUEST_STORAGE_KEY).toBe("cs_guest_quests_v1");
    expect(GUEST_QUESTS_STORAGE_KEY).toBe("cs_guest_quests_v1");

    const jsonIds = questsCatalogJson.quests.map((q) => q.id);
    expect(jsonIds).toEqual([...EXPECTED_QUEST_IDS]);
    expect(MAIN_QUESTS.map((q) => q.id)).toEqual([
      "join_community",
      "complete_profile",
      "connect_mcp",
      "explore_regions",
      "explore_resources",
      "explore_perks",
      "explore_events",
      "join_linkedin_group",
      "claim_certification",
      "claim_profile",
    ]);
    expect(SIDE_QUESTS).toHaveLength(10);
    expect(GENERAL_QUESTS).toHaveLength(20);
    expect(FOUNDERS_GUILD_QUEST.id).toBe("founders_guild_apply");
    expect(FOUNDERS_GUILD_QUEST.optional).toBe(true);
    expect(QUEST_CATALOG).toHaveLength(21);
  });

  it("maintains strict parity across data/quests.json, QUEST_CATALOG, guest sync, worker auth, karma, and home bands", () => {
    const jsonIds = questsCatalogJson.quests.map((q) => q.id);
    expect([...CATALOG_VALID_QUEST_IDS]).toEqual(jsonIds);
    expect([...GUEST_SYNCABLE_QUEST_IDS]).toEqual([]);
    expect([...VALID_QUEST_IDS]).toEqual(jsonIds);

    expect(questsCatalogJson.quests.every((q) => q.verification === "server_action")).toBe(true);
    expect(questsCatalogJson.quests.every((q) => q.guestSyncable === false)).toBe(true);

    expect(isValidQuestId("complete_profile")).toBe(true);
    expect(isValidQuestId("karma_angel_investors")).toBe(true);
    expect(isValidQuestId("not_a_real_quest")).toBe(false);
    expect(isSyncableQuestId("founders_guild_apply")).toBe(false);
    expect(getQuestById("connect_mcp")?.keeperSlug).toBe("webseidon");
    expect(getQuestById("complete_profile")?.keeperSlug).toBe("gameia");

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

  it("resolves active Hero quest through guest -> unverified -> onboarding -> main 3..10 -> champion", () => {
    const guest = resolveActiveHeroQuest(new Set(), { loggedIn: false, emailVerified: false });
    expect(guest.kind).toBe("guest");
    expect(guest.ctaLabel).toBe("Join Colorado Startups");
    expect(guest.opensOnboardingDialog).toBe(true);

    const unverified = resolveActiveHeroQuest(new Set(), { loggedIn: true, emailVerified: false });
    expect(unverified.kind).toBe("unverified");
    expect(unverified.ctaLabel).toBe("Verify Your Email");
    expect(unverified.opensOnboardingDialog).toBe(true);

    const onboarding = resolveActiveHeroQuest(new Set(["join_community"]), {
      loggedIn: true,
      emailVerified: true,
    });
    expect(onboarding.kind).toBe("onboarding");
    expect(onboarding.quest?.id).toBe("complete_profile");
    expect(onboarding.ctaLabel).toBe("Complete Onboarding");
    expect(onboarding.opensOnboardingDialog).toBe(true);

    const mcp = resolveActiveHeroQuest(new Set(["join_community", "complete_profile"]), {
      loggedIn: true,
      emailVerified: true,
    });
    expect(mcp.kind).toBe("main");
    expect(mcp.quest?.id).toBe("connect_mcp");
    expect(mcp.ctaLabel).toBe("Connect Your AI");
    expect(mcp.href).toBe("/connect/");
    expect(mcp.opensOnboardingDialog).toBe(false);

    const allMain = new Set(MAIN_QUESTS.map((q) => q.id));
    const champion = resolveActiveHeroQuest(allMain, { loggedIn: true, emailVerified: true });
    expect(champion.kind).toBe("champion");
    expect(champion.mainCompleted).toBe(10);
    expect(champion.mainTotal).toBe(10);
    expect(champion.href).toBe("/account/#quests");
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
    expect(byId.get("join_linkedin_group")?.href).toBe("/api/quests/go/join_linkedin_group");
  });

  it("lists only assigned Hero Agent keepers and excludes Assistwen (#545)", () => {
    const keepers = [...new Set(QUEST_CATALOG.map((q) => q.keeper))];
    expect(keepers).toEqual([
      "Gameia",
      "Webseidon",
      "Resourzeus",
      "Perkules",
      "Calendriel",
      "Linken",
      "Leaderbeard",
      "Guildalf",
    ]);
    expect(keepers).not.toContain("Assistwen");
  });

  it("accepts backward-compatible v1 catalogs and rejects invalid records", () => {
    const v1Valid = validateSiteQuestCatalogData({
      schema: SITE_QUEST_SCHEMA_V1_ID,
      version: 1,
      quests: [
        {
          id: "join_community",
          title: "Join Colorado Startups Community",
          description: "Complete onboarding.",
          category: "general",
          keeper: "Gameia",
          href: "/",
          verification: "server_action",
        },
      ],
    });
    expect(v1Valid.ok).toBe(true);

    const baseQuest = questsCatalogJson.quests[0]!;
    expect(validateSiteQuestCatalogData(null).ok).toBe(false);
    expect(validateSiteQuestCatalogData(JSON.parse('{"__proto__":{"polluted":true}}')).ok).toBe(false);
    expect(
      validateSiteQuestCatalogData({
        schema: SITE_QUEST_SCHEMA_ID,
        version: 2,
        quests: [baseQuest, { ...baseQuest }],
      }).ok,
    ).toBe(false);
    expect(
      validateSiteQuestCatalogData({
        schema: SITE_QUEST_SCHEMA_ID,
        version: 2,
        quests: [{ ...baseQuest, href: "javascript:alert(1)" }],
      }).ok,
    ).toBe(false);
    expect(
      validateSiteQuestCatalogData({
        schema: SITE_QUEST_SCHEMA_ID,
        version: 2,
        quests: [{ ...baseQuest, href: `https://${"u"}:${"p"}@example.org/` }],
      }).ok,
    ).toBe(false);
    expect(
      validateSiteQuestCatalogData({
        schema: SITE_QUEST_SCHEMA_ID,
        version: 2,
        quests: [{ ...baseQuest, prerequisites: ["does_not_exist"] }],
      }).ok,
    ).toBe(false);
    const cyclic = { schema: SITE_QUEST_SCHEMA_ID, version: 2, quests: [{ ...baseQuest } as Record<string, unknown>] };
    cyclic.quests[0]!.self = cyclic;
    expect(validateSiteQuestCatalogData(cyclic).ok).toBe(false);
    expect(
      validateSiteQuestCatalogData({
        schema: SITE_QUEST_SCHEMA_ID,
        version: 2,
        quests: [{ ...baseQuest, verification: "invalid_mode" }],
      }).ok,
    ).toBe(false);
  });
});
