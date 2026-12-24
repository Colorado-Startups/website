// Shared guest localStorage quest persistence and idempotent account sync.
// Submitted quest IDs are bound to the SHA-256 hash of the normalized email
// so another account signing in on the same browser never replays them.
// Zero third-party imports so up-front JS stays minimal.
import { hasLoggedInCookie } from "../../components/ui/header/account-slot";

export const GUEST_QUESTS_STORAGE_KEY = "cs_guest_quests_v1";
export const GUEST_BOUND_QUESTS_STORAGE_KEY = "cs_guest_quests_bound_v1";
const MAX_BOUND_IDENTITIES = 5;

export const GUEST_SYNCABLE_QUEST_IDS = [
  "join_community",
  "explore_regions",
  "explore_map",
  "explore_leaderboards",
  "explore_resources",
  "explore_perks",
  "explore_events",
  "join_linkedin_group",
  "connect_mcp",
  "claim_certification",
  "claim_profile",
  "karma_startups",
  "karma_investors",
  "karma_sponsors",
  "karma_mentors",
  "karma_contributors",
  "karma_economic_development",
  "founders_guild_apply",
] as const;

const SYNCABLE_SET: ReadonlySet<string> = new Set(GUEST_SYNCABLE_QUEST_IDS);
const HEX_SHA256_RE = /^[0-9a-f]{64}$/;

export interface PersistGuestQuestResult {
  quests: string[];
  persisted: boolean;
}

export function isSyncableQuestId(id: string): boolean {
  return SYNCABLE_SET.has(id);
}

function defaultStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors (private browsing / sandboxed iframes).
  }
  return null;
}

function normalizeQuestList(ids: readonly unknown[]): string[] {
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const item of ids) {
    if (typeof item === "string" && isSyncableQuestId(item) && !seen.has(item)) {
      seen.add(item);
      deduped.push(item);
    }
  }
  return deduped;
}

export async function hashEmailForGuestQuests(email: string): Promise<string | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  try {
    const digest = await subtle.digest("SHA-256", new TextEncoder().encode(normalized));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

export function readGuestQuests(storage?: Storage | null): string[] {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return [];
  let raw: string | null = null;
  try {
    raw = store.getItem(GUEST_QUESTS_STORAGE_KEY);
  } catch {
    return [];
  }
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return normalizeQuestList(parsed);
}

function writeGuestQuests(ids: readonly string[], storage?: Storage | null): PersistGuestQuestResult {
  const store = storage === undefined ? defaultStorage() : storage;
  const deduped = normalizeQuestList(ids);
  if (!store) return { quests: deduped, persisted: false };
  try {
    if (deduped.length === 0) {
      store.removeItem(GUEST_QUESTS_STORAGE_KEY);
    } else {
      store.setItem(GUEST_QUESTS_STORAGE_KEY, JSON.stringify(deduped));
    }
    return { quests: deduped, persisted: true };
  } catch {
    return { quests: deduped, persisted: false };
  }
}

function readBoundMap(storage?: Storage | null): Record<string, string[]> {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return {};
  let raw: string | null = null;
  try {
    raw = store.getItem(GUEST_BOUND_QUESTS_STORAGE_KEY);
  } catch {
    return {};
  }
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const map: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (HEX_SHA256_RE.test(key) && Array.isArray(value)) {
      const cleaned = normalizeQuestList(value);
      if (cleaned.length > 0) map[key] = cleaned;
    }
  }
  return map;
}

function writeBoundMap(map: Record<string, string[]>, storage?: Storage | null): boolean {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return false;
  const entries = Object.entries(map)
    .filter(([key, value]) => HEX_SHA256_RE.test(key) && value.length > 0)
    .slice(-MAX_BOUND_IDENTITIES);
  try {
    if (entries.length === 0) {
      store.removeItem(GUEST_BOUND_QUESTS_STORAGE_KEY);
    } else {
      const out: Record<string, string[]> = {};
      for (const [k, v] of entries) out[k] = v;
      store.setItem(GUEST_BOUND_QUESTS_STORAGE_KEY, JSON.stringify(out));
    }
    return true;
  } catch {
    return false;
  }
}

export function persistGuestQuest(questId: string, storage?: Storage | null): PersistGuestQuestResult {
  const current = readGuestQuests(storage);
  if (!isSyncableQuestId(questId)) return { quests: current, persisted: false };
  const next = current.includes(questId) ? current : [...current, questId];
  return writeGuestQuests(next, storage);
}

export function saveGuestQuest(questId: string, storage?: Storage | null): string[] {
  return persistGuestQuest(questId, storage).quests;
}

export function removeGuestQuests(questIds: readonly string[], storage?: Storage | null): string[] {
  const drop = new Set(questIds);
  const current = readGuestQuests(storage);
  const next = current.filter((id) => !drop.has(id));
  if (next.length === current.length) return current;
  return writeGuestQuests(next, storage).quests;
}

export async function bindGuestQuestsToEmail(
  email: string,
  questIds: readonly string[],
  storage?: Storage | null,
): Promise<boolean> {
  const validIds = normalizeQuestList(questIds);
  // Always drop submitted IDs from the unbound queue so a different account
  // signing in on this browser can never replay them.
  if (validIds.length > 0) {
    removeGuestQuests(validIds, storage);
  }
  const hash = await hashEmailForGuestQuests(email);
  if (!hash || validIds.length === 0) return false;
  const map = readBoundMap(storage);
  const merged = normalizeQuestList([...(map[hash] ?? []), ...validIds]);
  delete map[hash];
  map[hash] = merged;
  return writeBoundMap(map, storage);
}

export function clearGuestQuests(storage?: Storage | null): void {
  writeGuestQuests([], storage);
  writeBoundMap({}, storage);
}

export interface SyncGuestQuestsDeps {
  storage?: Storage | null;
  fetchImpl?: typeof fetch;
  cookie?: string;
  email?: string | null;
  ignoreCookieHint?: boolean;
}

export async function syncGuestQuestsToAccount(
  deps: SyncGuestQuestsDeps = {},
): Promise<{ synced: string[]; failed: string[]; unauthorized?: boolean }> {
  const unbound = readGuestQuests(deps.storage);
  const emailHash = deps.email ? await hashEmailForGuestQuests(deps.email) : null;
  const boundMap = emailHash ? readBoundMap(deps.storage) : {};
  const boundForEmail = emailHash ? (boundMap[emailHash] ?? []) : [];
  const pending = normalizeQuestList([...unbound, ...boundForEmail]);

  if (pending.length === 0) return { synced: [], failed: [] };

  if (deps.ignoreCookieHint !== true && !hasLoggedInCookie(deps.cookie)) {
    return { synced: [], failed: [] };
  }

  const fetchFn = deps.fetchImpl ?? (typeof fetch === "function" ? fetch : undefined);
  if (!fetchFn) return { synced: [], failed: [...pending] };

  const synced: string[] = [];
  const dropIds: string[] = [];
  const failed: string[] = [];
  let unauthorized = false;

  for (let i = 0; i < pending.length; i += 1) {
    const questId = pending[i]!;
    let res: Response;
    try {
      res = await fetchFn("/api/quests/complete", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ quest_id: questId }),
      });
    } catch {
      failed.push(questId);
      continue;
    }

    if (res.ok) {
      synced.push(questId);
      dropIds.push(questId);
    } else if (res.status === 400) {
      dropIds.push(questId);
    } else if (res.status === 401) {
      unauthorized = true;
      failed.push(...pending.slice(i));
      break;
    } else {
      failed.push(questId);
    }
  }

  if (dropIds.length > 0) {
    removeGuestQuests(dropIds, deps.storage);
    if (emailHash && boundForEmail.length > 0) {
      const dropSet = new Set(dropIds);
      const nextBound = boundForEmail.filter((id) => !dropSet.has(id));
      if (nextBound.length === 0) {
        delete boundMap[emailHash];
      } else {
        boundMap[emailHash] = nextBound;
      }
      writeBoundMap(boundMap, deps.storage);
    }
  }

  return unauthorized ? { synced, failed, unauthorized: true } : { synced, failed };
}
