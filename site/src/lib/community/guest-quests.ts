// Shared guest localStorage quest persistence and idempotent account sync.
// Unbound and email-bound quest IDs live in one atomic JSON record under
// GUEST_QUESTS_STORAGE_KEY so transfers never drop quests between writes.
// Submitted quest IDs are bound to the SHA-256 hash of the normalized email
// so another account signing in on the same browser never replays them.
// Zero third-party imports so up-front JS stays minimal.
import { hasLoggedInCookie } from "../../components/ui/header/account-slot";

export const GUEST_QUESTS_STORAGE_KEY = "cs_guest_quests_v1";
const MAX_BOUND_IDENTITIES = 5;

export const GUEST_SYNCABLE_QUEST_IDS = [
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

interface GuestQuestsRecord {
  unbound: string[];
  bound: Record<string, string[]>;
}

function sanitizeBoundMap(value: unknown): Record<string, string[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const map: Record<string, string[]> = {};
  for (const [key, ids] of Object.entries(value as Record<string, unknown>)) {
    if (HEX_SHA256_RE.test(key) && Array.isArray(ids)) {
      const cleaned = normalizeQuestList(ids);
      if (cleaned.length > 0) map[key] = cleaned;
    }
  }
  const entries = Object.entries(map).slice(-MAX_BOUND_IDENTITIES);
  const capped: Record<string, string[]> = {};
  for (const [key, ids] of entries) capped[key] = ids;
  return capped;
}

function readRecord(storage?: Storage | null): GuestQuestsRecord {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return { unbound: [], bound: {} };
  let raw: string | null = null;
  try {
    raw = store.getItem(GUEST_QUESTS_STORAGE_KEY);
  } catch {
    return { unbound: [], bound: {} };
  }
  if (!raw) return { unbound: [], bound: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { unbound: [], bound: {} };
  }
  if (Array.isArray(parsed)) {
    return { unbound: normalizeQuestList(parsed), bound: {} };
  }
  if (!parsed || typeof parsed !== "object") {
    return { unbound: [], bound: {} };
  }
  const obj = parsed as { unbound?: unknown; bound?: unknown };
  return {
    unbound: Array.isArray(obj.unbound) ? normalizeQuestList(obj.unbound) : [],
    bound: sanitizeBoundMap(obj.bound),
  };
}

function writeRecord(record: GuestQuestsRecord, storage?: Storage | null): boolean {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return false;
  const unbound = normalizeQuestList(record.unbound);
  const bound = sanitizeBoundMap(record.bound);
  try {
    if (unbound.length === 0 && Object.keys(bound).length === 0) {
      store.removeItem(GUEST_QUESTS_STORAGE_KEY);
    } else {
      store.setItem(GUEST_QUESTS_STORAGE_KEY, JSON.stringify({ unbound, bound }));
    }
    return true;
  } catch {
    return false;
  }
}

export function readGuestQuests(storage?: Storage | null): string[] {
  return readRecord(storage).unbound;
}

export function persistGuestQuest(questId: string, storage?: Storage | null): PersistGuestQuestResult {
  const record = readRecord(storage);
  if (!isSyncableQuestId(questId)) return { quests: record.unbound, persisted: false };
  const nextUnbound = record.unbound.includes(questId) ? record.unbound : [...record.unbound, questId];
  const persisted = writeRecord({ unbound: nextUnbound, bound: record.bound }, storage);
  return { quests: nextUnbound, persisted };
}

export function saveGuestQuest(questId: string, storage?: Storage | null): string[] {
  return persistGuestQuest(questId, storage).quests;
}

export function removeGuestQuests(questIds: readonly string[], storage?: Storage | null): string[] {
  const drop = new Set(questIds);
  const record = readRecord(storage);
  const nextUnbound = record.unbound.filter((id) => !drop.has(id));
  if (nextUnbound.length === record.unbound.length) return record.unbound;
  writeRecord({ unbound: nextUnbound, bound: record.bound }, storage);
  return nextUnbound;
}

export async function bindGuestQuestsToEmail(
  email: string,
  questIds: readonly string[],
  storage?: Storage | null,
): Promise<boolean> {
  const validIds = normalizeQuestList(questIds);
  if (validIds.length === 0) return true;

  const hash = await hashEmailForGuestQuests(email);
  const record = readRecord(storage);
  const validSet = new Set(validIds);
  const nextUnbound = record.unbound.filter((id) => !validSet.has(id));

  if (hash) {
    const merged = normalizeQuestList([...(record.bound[hash] ?? []), ...validIds]);
    const nextBound: Record<string, string[]> = { ...record.bound };
    delete nextBound[hash];
    nextBound[hash] = merged;

    if (writeRecord({ unbound: nextUnbound, bound: nextBound }, storage)) {
      return true;
    }
    if (Object.keys(nextBound).length > 1) {
      if (writeRecord({ unbound: nextUnbound, bound: { [hash]: merged } }, storage)) {
        return true;
      }
    }
  }

  // Transfer failed (no hash support or quota error): best-effort drop from unbound
  // so another account signing in on this browser never replays them.
  if (nextUnbound.length !== record.unbound.length) {
    writeRecord({ unbound: nextUnbound, bound: record.bound }, storage);
  }
  return false;
}

export function clearGuestQuests(storage?: Storage | null): void {
  writeRecord({ unbound: [], bound: {} }, storage);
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
  const record = readRecord(deps.storage);
  const emailHash = deps.email ? await hashEmailForGuestQuests(deps.email) : null;
  const boundForEmail = emailHash ? (record.bound[emailHash] ?? []) : [];
  const pending = normalizeQuestList([...record.unbound, ...boundForEmail]);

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
    const dropSet = new Set(dropIds);
    const latest = readRecord(deps.storage);
    const nextUnbound = latest.unbound.filter((id) => !dropSet.has(id));
    const nextBound: Record<string, string[]> = { ...latest.bound };
    if (emailHash && nextBound[emailHash]) {
      const remaining = nextBound[emailHash]!.filter((id) => !dropSet.has(id));
      if (remaining.length === 0) {
        delete nextBound[emailHash];
      } else {
        nextBound[emailHash] = remaining;
      }
    }
    writeRecord({ unbound: nextUnbound, bound: nextBound }, deps.storage);
  }

  return unauthorized ? { synced, failed, unauthorized: true } : { synced, failed };
}
