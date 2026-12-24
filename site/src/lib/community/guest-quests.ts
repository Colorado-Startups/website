// Shared guest localStorage quest persistence and idempotent account sync.
// Zero third-party imports so up-front JS stays minimal.
import { hasLoggedInCookie } from "../../components/ui/header/account-slot";

export const GUEST_QUESTS_STORAGE_KEY = "cs_guest_quests_v1";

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
  const seen = new Set<string>();
  for (const item of parsed) {
    if (typeof item === "string" && isSyncableQuestId(item)) {
      seen.add(item);
    }
  }
  return [...seen];
}

function writeGuestQuests(ids: readonly string[], storage?: Storage | null): string[] {
  const store = storage === undefined ? defaultStorage() : storage;
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (isSyncableQuestId(id) && !seen.has(id)) {
      seen.add(id);
      deduped.push(id);
    }
  }
  if (!store) return deduped;
  try {
    if (deduped.length === 0) {
      store.removeItem(GUEST_QUESTS_STORAGE_KEY);
    } else {
      store.setItem(GUEST_QUESTS_STORAGE_KEY, JSON.stringify(deduped));
    }
  } catch {
    // Ignore storage quota or restriction errors.
  }
  return deduped;
}

export function saveGuestQuest(questId: string, storage?: Storage | null): string[] {
  const current = readGuestQuests(storage);
  if (!isSyncableQuestId(questId)) return current;
  if (current.includes(questId)) return current;
  return writeGuestQuests([...current, questId], storage);
}

export function removeGuestQuests(questIds: readonly string[], storage?: Storage | null): string[] {
  const drop = new Set(questIds);
  const current = readGuestQuests(storage);
  const next = current.filter((id) => !drop.has(id));
  if (next.length === current.length) return current;
  return writeGuestQuests(next, storage);
}

export function clearGuestQuests(storage?: Storage | null): void {
  writeGuestQuests([], storage);
}

export interface SyncGuestQuestsDeps {
  storage?: Storage | null;
  fetchImpl?: typeof fetch;
  cookie?: string;
  ignoreCookieHint?: boolean;
}

export async function syncGuestQuestsToAccount(
  deps: SyncGuestQuestsDeps = {},
): Promise<{ synced: string[]; failed: string[]; unauthorized?: boolean }> {
  const pending = readGuestQuests(deps.storage);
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
  }

  return unauthorized ? { synced, failed, unauthorized: true } : { synced, failed };
}
