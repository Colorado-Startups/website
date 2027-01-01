import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  CHARACTER_NPC_BOUNDS,
  CHARACTER_NPC_DEFAULTS,
  CHARACTER_NPC_SCHEMA_ID,
  CHARACTER_NPC_SCHEMA_VERSION,
  CORE_NPC_PROP_IDS,
  DEFAULT_NPC_MOVEMENT,
  NPC_MOVEMENT_MODES,
  createCharacterNpcCatalog,
  isNpcMovementMode,
  validateCharacterNpc,
  validateCharacterNpcStageProps,
} from "../../../src/components/colympus/character-npc-contract";
import { NPC_PROP_IDS as RUNTIME_NPC_PROP_IDS } from "../../../src/components/colympus/npc-props";
import { buildHomeQuestBands } from "../../../src/components/home/home-quest-bands";
import { HOME_QUEST_GIVERS } from "../../../src/components/home/home-quest-givers";
import { HERO_AGENT_CARDS } from "../../../src/lib/agents/agents-view";
import { COLYMPUS_TEAM_ROSTER } from "../../../src/lib/colympus/team-bios";

const REPO = path.resolve(__dirname, "../../../..");
const MIRROR_DIR = path.join(REPO, "site/src/lib/colympus/character-npc");

const PINNED_SHA256 = {
  "character-npc.schema.json": "6cf2e4b473c97219280b26ce30559dd83518ac4c9a8fd7584e4618e307e04d04",
  "character-npc.mjs": "4698a1cfba9aae26e40fb6eacbea06158ffacb4b161f110c4ab7ee40ecd3b2c6",
  "character-npc.d.ts": "b152345f6dc88773dca97192d4c818d5afe36744a620eda4d60f1455499fb854",
} as const;

const CHARACTER_APP_SLUGS = [
  "assistwen",
  "calendriel",
  "gameia",
  "guildalf",
  "leaderbeard",
  "legallas",
  "linken",
  "perkules",
  "knowstor",
  "webseidon",
] as const;

function sha256(filePath: string): string {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

function readStringField(block: string, field: string, mode: "object" | "attr"): string {
  const re =
    mode === "object"
      ? new RegExp(`\\b${field}:\\s*"((?:\\\\.|[^"\\\\])*)"`)
      : new RegExp(`\\b${field}="((?:\\\\.|[^"\\\\])*)"`);
  const match = re.exec(block);
  if (!match) {
    throw new Error(`Missing string field "${field}" (${mode})`);
  }
  return JSON.parse(`"${match[1]}"`);
}

function readOptionalStringField(block: string, field: string, mode: "object" | "attr"): string | undefined {
  const re =
    mode === "object"
      ? new RegExp(`\\b${field}:\\s*"((?:\\\\.|[^"\\\\])*)"`)
      : new RegExp(`\\b${field}="((?:\\\\.|[^"\\\\])*)"`);
  const match = re.exec(block);
  return match ? JSON.parse(`"${match[1]}"`) : undefined;
}

describe("character-npc.schema.json verbatim mirror & parity", () => {
  it("matches pinned SHA-256 digests from Colorado-Startups/character-kit@e36bd6a", () => {
    for (const [file, expected] of Object.entries(PINNED_SHA256)) {
      expect(sha256(path.join(MIRROR_DIR, file)), `digest drift in ${file}`).toBe(expected);
    }
    expect(NPC_MOVEMENT_MODES).toEqual(["greeting", "dance", "battle"]);
    expect(DEFAULT_NPC_MOVEMENT).toBe("greeting");
    expect(isNpcMovementMode("greeting")).toBe(true);
    expect(isNpcMovementMode("fly")).toBe(false);
  });

  it("matches schema metadata, required keys, and core 10-prop runtime subset", () => {
    const schema = JSON.parse(
      readFileSync(path.join(MIRROR_DIR, "character-npc.schema.json"), "utf8"),
    ) as {
      $id: string;
      required: string[];
      properties: Record<string, { enum?: string[]; const?: unknown; default?: unknown; minimum?: number; maximum?: number }>;
    };

    expect(schema.$id).toBe(
      "https://github.com/Colorado-Startups/character-kit/blob/main/packages/game/character-npc.schema.json",
    );
    expect(schema.properties.schema?.const).toBe(CHARACTER_NPC_SCHEMA_ID);
    expect(schema.properties.version?.const).toBe(CHARACTER_NPC_SCHEMA_VERSION);
    expect(schema.required).toEqual([
      "slug",
      "modelUrl",
      "posterSrc",
      "questTitle",
      "questTask",
      "questWhy",
      "questReward",
      "disclosure",
    ]);

    const schemaProps = schema.properties.prop?.enum ?? [];
    expect(RUNTIME_NPC_PROP_IDS).toEqual(CORE_NPC_PROP_IDS);
    expect(CORE_NPC_PROP_IDS.length).toBe(10);
    for (const id of CORE_NPC_PROP_IDS) {
      expect(schemaProps).toContain(id);
    }

    expect(schema.properties.baseYaw?.default).toBe(CHARACTER_NPC_DEFAULTS.baseYaw);
    expect(schema.properties.cameraY?.default).toBe(CHARACTER_NPC_DEFAULTS.cameraY);
    expect(schema.properties.cameraZ?.default).toBe(CHARACTER_NPC_DEFAULTS.cameraZ);
    expect(schema.properties.baseYaw?.minimum).toBe(CHARACTER_NPC_BOUNDS.baseYaw.min);
    expect(schema.properties.baseYaw?.maximum).toBe(CHARACTER_NPC_BOUNDS.baseYaw.max);
    expect(schema.properties.cameraY?.minimum).toBe(CHARACTER_NPC_BOUNDS.cameraY.min);
    expect(schema.properties.cameraY?.maximum).toBe(CHARACTER_NPC_BOUNDS.cameraY.max);
    expect(schema.properties.cameraZ?.minimum).toBe(CHARACTER_NPC_BOUNDS.cameraZ.min);
    expect(schema.properties.cameraZ?.maximum).toBe(CHARACTER_NPC_BOUNDS.cameraZ.max);
  });

  it("keeps validator free of Three.js and node: imports and client entry lazy", () => {
    const validatorSrc = readFileSync(path.join(MIRROR_DIR, "character-npc.mjs"), "utf8");
    expect(validatorSrc).not.toMatch(/\bfrom\s+["']three(?:\/|["'])/);
    expect(validatorSrc).not.toMatch(/\bfrom\s+["']node:/);

    const clientEntry = readFileSync(
      path.join(REPO, "site/src/components/colympus/npc-stage.client.ts"),
      "utf8",
    );
    expect(clientEntry).not.toMatch(/^import\s+.*from\s+["']three/m);
    expect(clientEntry).not.toMatch(/^import\s+.*character-npc/m);
  });
});

describe("Wave 1 full-site CharacterNpcStage config validation", () => {
  it("validates all 10 character app pages as a unique catalog with on-disk assets", () => {
    const entries = CHARACTER_APP_SLUGS.map((slug) => {
      const filePath = path.join(REPO, "site/src/pages", `${slug}-app.astro`);
      const src = readFileSync(filePath, "utf8");
      const isLinken = slug === "linken";
      const match = isLinken
        ? /<CharacterNpcStage[\s\S]*?\/>/.exec(src)
        : /npc=\{\{[\s\S]*?\}\}/.exec(src);
      expect(match, `missing NPC block in ${slug}-app.astro`).not.toBeNull();
      const block = match![0];
      const mode = isLinken ? "attr" : "object";
      const modelUrl = readStringField(block, "modelUrl", mode);
      const posterSrc = readStringField(block, "posterSrc", mode);
      const prop = readStringField(block, "prop", mode);

      expect(existsSync(path.join(REPO, "site/public", modelUrl.replace(/^\//, ""))), `missing ${modelUrl}`).toBe(true);
      expect(existsSync(path.join(REPO, "site/public", posterSrc.replace(/^\//, ""))), `missing ${posterSrc}`).toBe(true);

      const npc = {
        schema: CHARACTER_NPC_SCHEMA_ID,
        version: CHARACTER_NPC_SCHEMA_VERSION,
        slug,
        modelUrl,
        posterSrc,
        prop,
        questTitle: readStringField(block, "questTitle", mode),
        questTask: readStringField(block, "questTask", mode),
        questWhy: readStringField(block, "questWhy", mode),
        questReward: readStringField(block, "questReward", mode),
        disclosure: readStringField(block, "disclosure", mode),
      };
      const result = validateCharacterNpc(npc);
      expect(result.ok, `${slug}-app.astro invalid: ${result.errors.join("; ")}`).toBe(true);
      return npc;
    });

    const catalog = createCharacterNpcCatalog(entries);
    expect(catalog.slugs).toEqual([...CHARACTER_APP_SLUGS]);
    expect(catalog.hasNpc("linken")).toBe(true);
  });

  it("validates home quest bands, quest givers, team grid, agents page, and inline NPC stages", () => {
    const bands = buildHomeQuestBands({
      resources: 758,
      companies: 120,
      investors: 40,
      sponsors: 10,
      mentors: 20,
      contributors: 50,
      perks: 30,
      perksTools: 15,
      perksToolsCap: "$100K",
      creditPrograms: 12,
      creditProgramsCap: "$350K",
      events: 25,
      regions: 7,
      colympus: 10,
      guides: 8,
    });
    expect(bands.length).toBe(6);
    for (const band of bands) {
      const validated = validateCharacterNpcStageProps({
        slug: band.slug,
        name: band.name,
        modelUrl: band.modelUrl,
        posterSrc: band.posterSrc,
        prop: band.prop,
        baseYaw: band.baseYaw,
        questTitle: band.questTitle,
        questTask: band.questTask,
        questWhy: band.questWhy,
        questReward: band.questReward,
        questDialogue: band.questDialogue,
        hasQuestBodySlot: false,
      });
      expect(validated.schema).toBe(CHARACTER_NPC_SCHEMA_ID);
    }

    for (const giver of HOME_QUEST_GIVERS) {
      const validated = validateCharacterNpcStageProps({
        slug: giver.slug,
        name: giver.name,
        modelUrl: giver.modelUrl,
        posterSrc: giver.posterSrc,
        prop: giver.prop,
        questTitle: giver.questTitle,
        questTask: "",
        questWhy: "",
        questReward: "",
        questDialogue: giver.questDialogue,
        hasQuestBodySlot: true,
      });
      expect(validated.schema).toBe(CHARACTER_NPC_SCHEMA_ID);
    }

    for (const member of COLYMPUS_TEAM_ROSTER) {
      const validated = validateCharacterNpcStageProps({
        slug: member.slug,
        name: member.name,
        modelUrl: member.modelUrl,
        posterSrc: member.posterSrc,
        prop: member.prop,
        questTitle: `Meet ${member.name}`,
        questTask: "",
        questWhy: "",
        questReward: "",
        disclosure: member.disclosure,
        questDialogue: member.catchphrase,
        hasQuestBodySlot: true,
      });
      expect(validated.schema).toBe(CHARACTER_NPC_SCHEMA_ID);
    }

    for (const agent of HERO_AGENT_CARDS) {
      const validated = validateCharacterNpcStageProps({
        slug: agent.id,
        name: agent.name,
        modelUrl: agent.modelUrl,
        posterSrc: agent.posterSrc,
        prop: agent.prop,
        questTitle: `Meet ${agent.name}`,
        questTask: "",
        questWhy: "",
        questReward: "",
        disclosure: agent.disclosure,
        questDialogue: agent.catchphrase,
        hasQuestBodySlot: true,
      });
      expect(validated.schema).toBe(CHARACTER_NPC_SCHEMA_ID);
    }

    const inlineFiles = [
      "site/src/components/home/sections/Hero.astro",
      "site/src/components/home/sections/LeaderbeardKarma.astro",
      "site/src/pages/founders/index.astro",
      "site/src/pages/connect.astro",
    ];
    for (const rel of inlineFiles) {
      const src = readFileSync(path.join(REPO, rel), "utf8");
      const match = /<CharacterNpcStage[\s\S]*?>/.exec(src);
      expect(match, `missing CharacterNpcStage in ${rel}`).not.toBeNull();
      const block = match![0];
      const validated = validateCharacterNpcStageProps({
        slug: readStringField(block, "slug", "attr"),
        name: readStringField(block, "name", "attr"),
        modelUrl: readStringField(block, "modelUrl", "attr"),
        posterSrc: readStringField(block, "posterSrc", "attr"),
        prop: readStringField(block, "prop", "attr") as (typeof CORE_NPC_PROP_IDS)[number],
        questTitle: readStringField(block, "questTitle", "attr"),
        questTask: readStringField(block, "questTask", "attr"),
        questWhy: readStringField(block, "questWhy", "attr"),
        questReward: readStringField(block, "questReward", "attr"),
        disclosure: readOptionalStringField(block, "disclosure", "attr"),
        questDialogue: readOptionalStringField(block, "questDialogue", "attr"),
        hasQuestBodySlot: false,
      });
      expect(validated.schema).toBe(CHARACTER_NPC_SCHEMA_ID);
    }
  });
});

describe("fail-closed negative validation", () => {
  const validBase = {
    slug: "linken",
    modelUrl: "/art/characters/linken-ocarina.glb",
    posterSrc: "/art/characters/linken-preview.webp",
    prop: "ocarina" as const,
    baseYaw: 0,
    cameraY: 1.02,
    cameraZ: 3.85,
    questTitle: "Download the Colympus App",
    questTask: "Download Colympus to unlock Linken.",
    questWhy: "Connect the AI apps you already use.",
    questReward: "Colympus App + Founders Guild",
    disclosure: "Linken is a Hero Agent in Colympus.",
  };

  it("rejects malformed slugs, traversal URLs, invalid props, out-of-range cameras, and unsafe keys", () => {
    expect(validateCharacterNpc({ ...validBase, slug: "Bad_Slug!" }).ok).toBe(false);
    expect(validateCharacterNpc({ ...validBase, modelUrl: "/art/../secret.glb" }).ok).toBe(false);
    expect(validateCharacterNpc({ ...validBase, modelUrl: "/art/characters/linken.png" }).ok).toBe(false);
    expect(validateCharacterNpc({ ...validBase, posterSrc: "/art/characters/linken.svg" }).ok).toBe(false);
    expect(validateCharacterNpc({ ...validBase, prop: "sword" }).ok).toBe(false);
    expect(validateCharacterNpc({ ...validBase, baseYaw: 99 }).ok).toBe(false);
    expect(validateCharacterNpc({ ...validBase, cameraY: 0 }).ok).toBe(false);
    expect(validateCharacterNpc({ ...validBase, cameraZ: 20 }).ok).toBe(false);
    expect(validateCharacterNpc({ ...validBase, defaultMovement: "fly" }).ok).toBe(false);
    expect(validateCharacterNpc({ ...validBase, movements: { fly: "Nope" } }).ok).toBe(false);
    expect(
      validateCharacterNpc({
        ...validBase,
        defaultMovement: "greeting",
        movements: {
          greeting: "Greeting_Energetic_Welcome",
          dance: ["Dance_Step_Hip_Hop_Dance", "Dance_Breakdance_1990"],
          battle: "Battle_Double_Blade_Spin",
        },
      }).ok,
    ).toBe(true);
    expect(validateCharacterNpc({ ...validBase, extraKey: "nope" }).ok).toBe(false);

    const polluted = JSON.parse(`{"__proto__":{"polluted":true}}`);
    expect(validateCharacterNpc({ ...validBase, ...polluted }).ok).toBe(false);
  });

  it("rejects empty or control-character quest fields when no quest-body slot is provided", () => {
    expect(() =>
      validateCharacterNpcStageProps({
        ...validBase,
        name: "Linken",
        questTask: "",
        hasQuestBodySlot: false,
      }),
    ).toThrow(TypeError);
    expect(() =>
      validateCharacterNpcStageProps({
        ...validBase,
        name: "Linken",
        questWhy: "line1\nline2",
        hasQuestBodySlot: false,
      }),
    ).toThrow(TypeError);
    expect(() =>
      validateCharacterNpcStageProps({
        ...validBase,
        name: "Linken",
        questReward: "   ",
        hasQuestBodySlot: false,
      }),
    ).toThrow(TypeError);
    expect(() =>
      validateCharacterNpcStageProps({
        ...validBase,
        name: "Linken",
        disclosure: "bad\u0000text",
        hasQuestBodySlot: false,
      }),
    ).toThrow(TypeError);
  });

  it("rejects overlength questReward and invalid non-empty fields even with a quest-body slot", () => {
    const tooLongReward = "R".repeat(161);
    expect(() =>
      validateCharacterNpcStageProps({
        ...validBase,
        name: "Linken",
        questReward: tooLongReward,
        hasQuestBodySlot: false,
      }),
    ).toThrow(TypeError);
    expect(() =>
      validateCharacterNpcStageProps({
        ...validBase,
        name: "Linken",
        questReward: tooLongReward,
        hasQuestBodySlot: true,
      }),
    ).toThrow(TypeError);
    expect(() =>
      validateCharacterNpcStageProps({
        ...validBase,
        name: "Linken",
        questTask: "   ",
        hasQuestBodySlot: true,
      }),
    ).toThrow(TypeError);
    expect(() =>
      validateCharacterNpcStageProps({
        ...validBase,
        name: "Linken",
        questWhy: "bad\nwhy",
        hasQuestBodySlot: true,
      }),
    ).toThrow(TypeError);

    // Empty reward with a custom slot uses a code-point-safe 160-char fallback from dialogue.
    const longEmojiDialogue = `${"A".repeat(159)}🎯${"B".repeat(10)}`;
    const validated = validateCharacterNpcStageProps({
      ...validBase,
      name: "Linken",
      questTask: "",
      questWhy: "",
      questReward: "",
      questDialogue: longEmojiDialogue,
      hasQuestBodySlot: true,
    });
    expect([...validated.questReward].length).toBe(160);
    expect(validated.questReward.endsWith("🎯")).toBe(true);
  });
});
