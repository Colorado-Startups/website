// Single declarative quest catalog derived from data/quests.json (aligned to
// @colorado-startups/character-kit/game site-quests.schema.json v1).
// Zero Zod and zero third-party imports so /account/ and /login/ client
// bundles stay Zod-free and under budget.
// test/unit/community/quests-catalog.test.ts asserts parity with
// WAYS_IN["linkedin-group"], KARMA_QUESTS, HOME_QUEST_BAND_IDS, and
// KARMA_QUEST_BY_TARGET.
import questsCatalogRaw from "../../../../data/quests.json";

export const SITE_QUEST_SCHEMA_ID = "colorado-startups.site-quests/v1" as const;
export const SITE_QUEST_VERIFICATION_MODES = [
  "self_report",
  "server_action",
  "signed_evidence",
] as const;

export type QuestVerificationMode = (typeof SITE_QUEST_VERIFICATION_MODES)[number];
export type QuestGroup = "general" | "founders_guild";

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
  readonly verification: QuestVerificationMode;
  readonly guestSyncable: boolean;
  readonly optional: boolean;
  readonly xp: number;
  readonly evidenceIssuers?: readonly string[];
}

export interface ValidatedSiteQuestCatalogData {
  readonly schema: typeof SITE_QUEST_SCHEMA_ID;
  readonly version: 1;
  readonly storageKey: string;
  readonly quests: readonly QuestCatalogItem[];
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
const VERIFICATION_SET: ReadonlySet<string> = new Set(SITE_QUEST_VERIFICATION_MODES);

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
  if (input.schema !== SITE_QUEST_SCHEMA_ID) {
    errors.push(`schema must equal "${SITE_QUEST_SCHEMA_ID}"`);
  }
  if (input.version !== 1) {
    errors.push("version must equal integer 1");
  }
  const storageKey = input.storageKey === undefined ? "cs_guest_quests_v1" : input.storageKey;
  if (typeof storageKey !== "string" || !STORAGE_KEY_RE.test(storageKey)) {
    errors.push("storageKey must match /^[a-z0-9_.-]{1,64}$/");
  }

  const quests: QuestCatalogItem[] = [];
  const seenIds = new Set<string>();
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
      if (typeof raw.title !== "string" || raw.title.trim().length === 0 || raw.title.length > 160 || CONTROL_RE.test(raw.title)) {
        errors.push(`${prefix}.title is invalid`);
      }
      if (
        typeof raw.description !== "string"
        || raw.description.trim().length === 0
        || raw.description.length > 500
        || CONTROL_RE.test(raw.description)
      ) {
        errors.push(`${prefix}.description is invalid`);
      }
      if (typeof raw.category !== "string" || !CATEGORY_RE.test(raw.category)) {
        errors.push(`${prefix}.category is invalid`);
      }
      if (typeof raw.keeper !== "string" || raw.keeper.trim().length === 0 || raw.keeper.length > 64 || CONTROL_RE.test(raw.keeper)) {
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

  if (errors.length > 0) {
    return { ok: false, catalog: null, errors };
  }

  return {
    ok: true,
    catalog: Object.freeze({
      schema: SITE_QUEST_SCHEMA_ID,
      version: 1,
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

export const FOUNDERS_GUILD_QUEST: QuestCatalogItem = QUEST_CATALOG.find(
  (q) => q.group === "founders_guild",
)!;
