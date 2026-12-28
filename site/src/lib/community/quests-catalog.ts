// Single declarative quest catalog derived from data/quests.json (aligned to
// @colorado-startups/character-kit/game site-quests.schema.json v2, with
// backward-compatible validation for v1 catalogs).
// Zero Zod and zero third-party imports so /account/, /login/, and / client
// bundles stay Zod-free and under budget.
// test/unit/community/quests-catalog.test.ts asserts parity with
// WAYS_IN["linkedin-group"], KARMA_QUESTS, HOME_QUEST_BAND_IDS, and
// KARMA_QUEST_BY_TARGET.
import questsCatalogRaw from "../../../../data/quests.json";

export const SITE_QUEST_SCHEMA_V1_ID = "colorado-startups.site-quests/v1" as const;
export const SITE_QUEST_SCHEMA_ID = "colorado-startups.site-quests/v2" as const;
export const SITE_QUEST_VERIFICATION_MODES = [
  "self_report",
  "server_action",
  "signed_evidence",
] as const;
export const SITE_QUEST_TRACKS = ["main", "side"] as const;

export type QuestVerificationMode = (typeof SITE_QUEST_VERIFICATION_MODES)[number];
export type QuestTrack = (typeof SITE_QUEST_TRACKS)[number];
export type QuestGroup = "general" | "founders_guild";
export type SupportedSchemaId = typeof SITE_QUEST_SCHEMA_V1_ID | typeof SITE_QUEST_SCHEMA_ID;

export interface QuestHeroMetadata {
  readonly badge: string;
  readonly plateHint: string;
  readonly ctaLabel: string;
  readonly dialogTitle?: string;
  readonly dialogDialogue?: string;
  readonly opensOnboardingDialog?: boolean;
}

export interface QuestCatalogItem {
  readonly id: string;
  readonly title: string;
  readonly keeper: string;
  readonly keeperSlug?: string;
  readonly href: string;
  readonly anchor?: string;
  readonly description: string;
  readonly category: string;
  readonly group: QuestGroup;
  readonly track: QuestTrack;
  readonly order?: number;
  readonly prerequisites?: readonly string[];
  readonly hero?: QuestHeroMetadata;
  readonly verification: QuestVerificationMode;
  readonly guestSyncable: boolean;
  readonly optional: boolean;
  readonly xp: number;
  readonly evidenceIssuers?: readonly string[];
}

export interface ValidatedSiteQuestCatalogData {
  readonly schema: SupportedSchemaId;
  readonly version: 1 | 2;
  readonly storageKey: string;
  readonly quests: readonly QuestCatalogItem[];
}

export interface ActiveHeroQuest {
  readonly kind: "guest" | "unverified" | "onboarding" | "main" | "champion";
  readonly quest: QuestCatalogItem | null;
  readonly badge: string;
  readonly plateHint: string;
  readonly ctaLabel: string;
  readonly href: string;
  readonly external: boolean;
  readonly dialogTitle: string;
  readonly dialogDialogue: string;
  readonly opensOnboardingDialog: boolean;
  readonly mainCompleted: number;
  readonly mainTotal: number;
}

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const STORAGE_KEY_RE = /^[a-z0-9_.-]{1,64}$/;
const QUEST_ID_RE = /^[a-z][a-z0-9_]{1,63}$/;
const CATEGORY_RE = /^[a-z][a-z0-9_-]{1,63}$/;
const KEEPER_SLUG_RE = /^[a-z][a-z0-9-]{0,63}$/;
const ANCHOR_RE = /^#[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const ISSUER_RE = /^[a-z][a-z0-9._:-]{0,127}$/;
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
const CONTROL_OR_WS_RE = /[\s\u0000-\u001f\u007f]/;
const TOP_LEVEL_KEYS = new Set(["schema", "version", "storageKey", "quests"]);
const QUEST_KEYS = new Set([
  "id",
  "title",
  "description",
  "category",
  "track",
  "order",
  "prerequisites",
  "hero",
  "keeper",
  "keeperSlug",
  "href",
  "anchor",
  "verification",
  "guestSyncable",
  "optional",
  "xp",
  "evidenceIssuers",
]);
const HERO_KEYS = new Set([
  "badge",
  "plateHint",
  "ctaLabel",
  "dialogTitle",
  "dialogDialogue",
  "opensOnboardingDialog",
]);
const VERIFICATION_SET: ReadonlySet<string> = new Set(SITE_QUEST_VERIFICATION_MODES);
const TRACK_SET: ReadonlySet<string> = new Set(SITE_QUEST_TRACKS);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasUnsafeKeyRecursive(root: unknown): boolean {
  const visited = new WeakSet<object>();
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === null || typeof current !== "object") continue;
    if (visited.has(current)) continue;
    visited.add(current);
    if (Array.isArray(current)) {
      for (const item of current) stack.push(item);
      continue;
    }
    const obj = current as Record<string, unknown>;
    for (const key of Object.keys(obj)) {
      if (UNSAFE_KEYS.has(key)) return true;
      stack.push(obj[key]);
    }
  }
  return false;
}

function isSafeQuestHref(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 300) return false;
  if (CONTROL_OR_WS_RE.test(value)) return false;
  if (value.startsWith("/")) {
    return !value.startsWith("//") && !value.startsWith("/\\");
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

function isSafeText(value: unknown, maxLen: number): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= maxLen &&
    !CONTROL_RE.test(value)
  );
}

function validateHeroMetadata(raw: unknown, prefix: string, errors: string[]): QuestHeroMetadata | undefined {
  if (!isPlainObject(raw)) {
    errors.push(`${prefix}.hero must be a plain object`);
    return undefined;
  }
  for (const key of Object.keys(raw)) {
    if (!HERO_KEYS.has(key)) errors.push(`${prefix}.hero has unknown property: ${key}`);
  }
  if (!isSafeText(raw.badge, 64)) errors.push(`${prefix}.hero.badge is invalid`);
  if (!isSafeText(raw.plateHint, 80)) errors.push(`${prefix}.hero.plateHint is invalid`);
  if (!isSafeText(raw.ctaLabel, 48)) errors.push(`${prefix}.hero.ctaLabel is invalid`);
  if (raw.dialogTitle !== undefined && !isSafeText(raw.dialogTitle, 120)) {
    errors.push(`${prefix}.hero.dialogTitle is invalid`);
  }
  if (raw.dialogDialogue !== undefined && !isSafeText(raw.dialogDialogue, 360)) {
    errors.push(`${prefix}.hero.dialogDialogue is invalid`);
  }
  if (raw.opensOnboardingDialog !== undefined && typeof raw.opensOnboardingDialog !== "boolean") {
    errors.push(`${prefix}.hero.opensOnboardingDialog must be a boolean`);
  }
  if (errors.length > 0) return undefined;
  return Object.freeze({
    badge: raw.badge as string,
    plateHint: raw.plateHint as string,
    ctaLabel: raw.ctaLabel as string,
    ...(raw.dialogTitle !== undefined ? { dialogTitle: raw.dialogTitle as string } : {}),
    ...(raw.dialogDialogue !== undefined ? { dialogDialogue: raw.dialogDialogue as string } : {}),
    ...(raw.opensOnboardingDialog !== undefined
      ? { opensOnboardingDialog: raw.opensOnboardingDialog as boolean }
      : {}),
  });
}

export function validateSiteQuestCatalogData(
  input: unknown,
): { ok: true; catalog: ValidatedSiteQuestCatalogData; errors: [] } | { ok: false; catalog: null; errors: string[] } {
  const errors: string[] = [];
  if (!isPlainObject(input)) {
    return { ok: false, catalog: null, errors: ["catalog must be a plain object"] };
  }
  if (hasUnsafeKeyRecursive(input)) {
    return { ok: false, catalog: null, errors: ["catalog contains forbidden prototype key"] };
  }

  for (const key of Object.keys(input)) {
    if (!TOP_LEVEL_KEYS.has(key)) errors.push(`unknown top-level property: ${key}`);
  }
  const isV1 = input.schema === SITE_QUEST_SCHEMA_V1_ID && input.version === 1;
  const isV2 = input.schema === SITE_QUEST_SCHEMA_ID && input.version === 2;
  if (!isV1 && !isV2) {
    errors.push(`schema/version must be ("${SITE_QUEST_SCHEMA_V1_ID}", 1) or ("${SITE_QUEST_SCHEMA_ID}", 2)`);
  }

  const storageKey = input.storageKey === undefined ? "cs_guest_quests_v1" : input.storageKey;
  if (typeof storageKey !== "string" || !STORAGE_KEY_RE.test(storageKey)) {
    errors.push("storageKey must match /^[a-z0-9_.-]{1,64}$/");
  }

  const quests: QuestCatalogItem[] = [];
  const seenIds = new Set<string>();
  const seenMainOrders = new Set<number>();
  const prereqsToVerify: Array<{ prefix: string; prereqs: readonly string[] }> = [];

  if (!Array.isArray(input.quests) || input.quests.length === 0 || input.quests.length > 256) {
    errors.push("quests must be a non-empty array with at most 256 entries");
  } else {
    for (let i = 0; i < input.quests.length; i += 1) {
      const raw = input.quests[i];
      const prefix = `quests[${i}]`;
      if (!isPlainObject(raw)) {
        errors.push(`${prefix} must be a plain object`);
        continue;
      }
      for (const key of Object.keys(raw)) {
        if (!QUEST_KEYS.has(key)) errors.push(`${prefix} has unknown property: ${key}`);
      }
      if (typeof raw.id !== "string" || !QUEST_ID_RE.test(raw.id)) {
        errors.push(`${prefix}.id is invalid`);
      } else if (seenIds.has(raw.id)) {
        errors.push(`${prefix}.id duplicates "${raw.id}"`);
      } else {
        seenIds.add(raw.id);
      }
      if (!isSafeText(raw.title, 160)) {
        errors.push(`${prefix}.title is invalid`);
      }
      if (!isSafeText(raw.description, 500)) {
        errors.push(`${prefix}.description is invalid`);
      }
      if (typeof raw.category !== "string" || !CATEGORY_RE.test(raw.category)) {
        errors.push(`${prefix}.category is invalid`);
      }
      const track: QuestTrack =
        raw.track === undefined ? "side" : typeof raw.track === "string" && TRACK_SET.has(raw.track) ? (raw.track as QuestTrack) : "side";
      if (raw.track !== undefined && (typeof raw.track !== "string" || !TRACK_SET.has(raw.track))) {
        errors.push(`${prefix}.track is invalid`);
      }
      if (raw.order !== undefined) {
        if (!Number.isInteger(raw.order) || (raw.order as number) < 1 || (raw.order as number) > 256) {
          errors.push(`${prefix}.order must be a positive integer`);
        } else if (track === "main") {
          const ord = raw.order as number;
          if (seenMainOrders.has(ord)) errors.push(`${prefix}.order duplicates main order ${ord}`);
          else seenMainOrders.add(ord);
        }
      } else if (isV2 && track === "main") {
        errors.push(`${prefix}.order is required for main track quests in v2`);
      }

      let prerequisites: readonly string[] | undefined;
      if (raw.prerequisites !== undefined) {
        if (!Array.isArray(raw.prerequisites) || raw.prerequisites.length > 16) {
          errors.push(`${prefix}.prerequisites is invalid`);
        } else {
          const cleaned: string[] = [];
          const seenPre = new Set<string>();
          for (const pre of raw.prerequisites) {
            if (typeof pre !== "string" || !QUEST_ID_RE.test(pre) || seenPre.has(pre)) {
              errors.push(`${prefix}.prerequisites entry is invalid`);
            } else {
              seenPre.add(pre);
              cleaned.push(pre);
            }
          }
          prerequisites = Object.freeze(cleaned);
          prereqsToVerify.push({ prefix, prereqs: prerequisites });
        }
      }

      let hero: QuestHeroMetadata | undefined;
      if (raw.hero !== undefined) {
        const before = errors.length;
        hero = validateHeroMetadata(raw.hero, prefix, errors);
        if (errors.length > before) hero = undefined;
      }

      if (!isSafeText(raw.keeper, 64)) {
        errors.push(`${prefix}.keeper is invalid`);
      }
      if (raw.keeperSlug !== undefined && (typeof raw.keeperSlug !== "string" || !KEEPER_SLUG_RE.test(raw.keeperSlug))) {
        errors.push(`${prefix}.keeperSlug is invalid`);
      }
      if (!isSafeQuestHref(raw.href)) {
        errors.push(`${prefix}.href must be a safe relative path or https URL`);
      }
      if (raw.anchor !== undefined && (typeof raw.anchor !== "string" || !ANCHOR_RE.test(raw.anchor))) {
        errors.push(`${prefix}.anchor is invalid`);
      }
      if (typeof raw.verification !== "string" || !VERIFICATION_SET.has(raw.verification)) {
        errors.push(`${prefix}.verification is invalid`);
      }
      if (raw.guestSyncable !== undefined && typeof raw.guestSyncable !== "boolean") {
        errors.push(`${prefix}.guestSyncable must be a boolean`);
      }
      if (raw.optional !== undefined && typeof raw.optional !== "boolean") {
        errors.push(`${prefix}.optional must be a boolean`);
      }
      if (raw.xp !== undefined && (!Number.isInteger(raw.xp) || (raw.xp as number) < 0 || (raw.xp as number) > 100_000)) {
        errors.push(`${prefix}.xp must be an integer between 0 and 100000`);
      }
      let evidenceIssuers: readonly string[] | undefined;
      if (raw.evidenceIssuers !== undefined) {
        if (!Array.isArray(raw.evidenceIssuers) || raw.evidenceIssuers.length === 0 || raw.evidenceIssuers.length > 16) {
          errors.push(`${prefix}.evidenceIssuers is invalid`);
        } else {
          const seenIssuers = new Set<string>();
          const cleaned: string[] = [];
          for (const issuer of raw.evidenceIssuers) {
            if (typeof issuer !== "string" || !ISSUER_RE.test(issuer) || seenIssuers.has(issuer)) {
              errors.push(`${prefix}.evidenceIssuers entry is invalid`);
            } else {
              seenIssuers.add(issuer);
              cleaned.push(issuer);
            }
          }
          evidenceIssuers = Object.freeze(cleaned);
        }
      }

      if (errors.length === 0) {
        const category = raw.category as string;
        const group: QuestGroup = category === "founders_guild" ? "founders_guild" : "general";
        quests.push(
          Object.freeze({
            id: raw.id as string,
            title: raw.title as string,
            keeper: raw.keeper as string,
            ...(raw.keeperSlug !== undefined ? { keeperSlug: raw.keeperSlug as string } : {}),
            href: raw.href as string,
            ...(raw.anchor !== undefined ? { anchor: raw.anchor as string } : {}),
            description: raw.description as string,
            category,
            group,
            track,
            ...(raw.order !== undefined ? { order: raw.order as number } : {}),
            ...(prerequisites !== undefined ? { prerequisites } : {}),
            ...(hero !== undefined ? { hero } : {}),
            verification: raw.verification as QuestVerificationMode,
            guestSyncable: (raw.guestSyncable as boolean | undefined) ?? true,
            optional: (raw.optional as boolean | undefined) ?? false,
            xp: (raw.xp as number | undefined) ?? 0,
            ...(evidenceIssuers !== undefined ? { evidenceIssuers } : {}),
          }),
        );
      }
    }
  }

  for (const { prefix, prereqs } of prereqsToVerify) {
    for (const pre of prereqs) {
      if (!seenIds.has(pre)) {
        errors.push(`${prefix}.prerequisites references unknown quest "${pre}"`);
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, catalog: null, errors };
  }

  return {
    ok: true,
    catalog: Object.freeze({
      schema: input.schema as SupportedSchemaId,
      version: input.version as 1 | 2,
      storageKey: storageKey as string,
      quests: Object.freeze(quests),
    }),
    errors: [],
  };
}

const VALIDATED = validateSiteQuestCatalogData(questsCatalogRaw);
if (!VALIDATED.ok) {
  throw new TypeError(`Invalid data/quests.json: ${VALIDATED.errors.join("; ")}`);
}

export const QUEST_STORAGE_KEY: string = VALIDATED.catalog.storageKey;
export const QUEST_CATALOG: readonly QuestCatalogItem[] = VALIDATED.catalog.quests;

export const VALID_QUEST_IDS: readonly string[] = Object.freeze(QUEST_CATALOG.map((q) => q.id));
export const GUEST_SYNCABLE_QUEST_IDS: readonly string[] = Object.freeze(
  QUEST_CATALOG.filter((q) => q.guestSyncable).map((q) => q.id),
);

const QUEST_BY_ID: ReadonlyMap<string, QuestCatalogItem> = new Map(QUEST_CATALOG.map((q) => [q.id, q]));
const SYNCABLE_SET: ReadonlySet<string> = new Set(GUEST_SYNCABLE_QUEST_IDS);

export function isValidQuestId(value: string): boolean {
  return QUEST_BY_ID.has(value);
}

export function isSyncableQuestId(value: string): boolean {
  return SYNCABLE_SET.has(value);
}

export function getQuestById(id: string): QuestCatalogItem | undefined {
  return QUEST_BY_ID.get(id);
}

export const GENERAL_QUESTS: readonly QuestCatalogItem[] = Object.freeze(
  QUEST_CATALOG.filter((q) => q.group === "general"),
);

export const MAIN_QUESTS: readonly QuestCatalogItem[] = Object.freeze(
  GENERAL_QUESTS.filter((q) => q.track === "main").sort((a, b) => (a.order ?? 999) - (b.order ?? 999)),
);

export const SIDE_QUESTS: readonly QuestCatalogItem[] = Object.freeze(
  GENERAL_QUESTS.filter((q) => q.track === "side"),
);

export const FOUNDERS_GUILD_QUEST: QuestCatalogItem = QUEST_CATALOG.find(
  (q) => q.group === "founders_guild",
)!;

export function resolveActiveHeroQuest(
  completedIds: ReadonlySet<string>,
  opts: { loggedIn: boolean; emailVerified: boolean },
): ActiveHeroQuest {
  const mainTotal = MAIN_QUESTS.length;
  const mainCompleted = MAIN_QUESTS.reduce((count, q) => count + (completedIds.has(q.id) ? 1 : 0), 0);
  const starter = getQuestById("join_community") ?? MAIN_QUESTS[0] ?? null;

  if (!opts.loggedIn) {
    return {
      kind: "guest",
      quest: starter,
      badge: starter?.hero?.badge ?? "Starter Quest",
      plateHint: starter?.hero?.plateHint ?? "Starter Quest: Join Startupers",
      ctaLabel: starter?.hero?.ctaLabel ?? "Join Colorado Startups",
      href: "/join/slack/",
      external: false,
      dialogTitle: "Welcome, Startuper",
      dialogDialogue:
        "Building a startup is better with peers beside you, friends helping first, and Colorado's resources within reach. Plug into your region, the Startupers newsletter, and Slack.",
      opensOnboardingDialog: true,
      mainCompleted,
      mainTotal,
    };
  }

  if (!opts.emailVerified) {
    return {
      kind: "unverified",
      quest: starter,
      badge: "Starter Quest · Verify Email",
      plateHint: "Verify Email to Unlock Badge",
      ctaLabel: "Verify Your Email",
      href: "/account/?next=%2F%23join#settings",
      external: false,
      dialogTitle: "Verify Your Email",
      dialogDialogue:
        "Verify your email address in Account Settings to unlock your Membership Badge and continue your onboarding quest.",
      opensOnboardingDialog: true,
      mainCompleted,
      mainTotal,
    };
  }

  const next = MAIN_QUESTS.find((q) => !completedIds.has(q.id));
  if (next) {
    const opensOnboardingDialog = next.hero?.opensOnboardingDialog === true;
    const href = next.href;
    return {
      kind: opensOnboardingDialog ? "onboarding" : "main",
      quest: next,
      badge: next.hero?.badge ?? `Main Quest ${next.order ?? 1} of ${mainTotal}`,
      plateHint: next.hero?.plateHint ?? `Next Quest: ${next.title}`,
      ctaLabel: next.hero?.ctaLabel ?? next.title,
      href,
      external: href.startsWith("https://"),
      dialogTitle: next.hero?.dialogTitle ?? next.title,
      dialogDialogue: next.hero?.dialogDialogue ?? next.description,
      opensOnboardingDialog,
      mainCompleted,
      mainTotal,
    };
  }

  return {
    kind: "champion",
    quest: null,
    badge: "Main Storyline Complete",
    plateHint: "Champion: Explore Side Quests",
    ctaLabel: "View Your Quests",
    href: "/account/#quests",
    external: false,
    dialogTitle: "Main Storyline Complete",
    dialogDialogue:
      "You completed every Main Quest across Colorado Startups. Explore side quests or update your profile anytime in your Account.",
    opensOnboardingDialog: false,
    mainCompleted,
    mainTotal,
  };
}
