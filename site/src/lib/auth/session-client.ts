// Shared per-page promise cache for /api/auth/me and /api/quests/list.
// Strictly gated on cs_logged_in=1 so anonymous visitors trigger 0 Worker calls.
// Zero Zod and zero third-party imports so up-front JS stays under budget.

import {
  AUTH_STATE_EVENT,
  clearLoggedInCookie,
  hasLoggedInCookie,
} from "../../components/ui/header/account-slot";

export const QUESTS_UPDATED_EVENT = "cs:quests-updated";

export interface SessionMember {
  id?: string;
  email?: string;
  email_verified?: boolean;
  display_name?: string | null;
  company?: string | null;
  website_url?: string | null;
  linkedin_url?: string | null;
  role?: string | null;
  region?: string | null;
}

export interface SessionQuestEntry {
  quest_id: string;
  completed: boolean;
  completed_at: string | null;
}

export type MicrosoftAccountType = "work" | "personal" | null;

export interface SessionMeResult {
  ok: boolean;
  status: number;
  member: SessionMember | null;
  linkedProviders?: string[];
  configuredProviders?: Record<string, boolean>;
  microsoftAccountType?: MicrosoftAccountType;
}

export interface SessionQuestsResult {
  ok: boolean;
  status: number;
  quests: SessionQuestEntry[];
  completedCount: number;
  totalCount: number;
}

export interface SessionFetchOptions {
  cookie?: string;
  fetchImpl?: typeof fetch;
  force?: boolean;
}

let mePromise: Promise<SessionMeResult> | null = null;
let questsPromise: Promise<SessionQuestsResult> | null = null;
let cachedQuestsValue: SessionQuestsResult | null = null;
let cacheEpoch = 0;
let authListenerBound = false;

export function resetSessionClientCache(): void {
  cacheEpoch += 1;
  mePromise = null;
  questsPromise = null;
  cachedQuestsValue = null;
}

function bindAuthStateListener(): void {
  if (authListenerBound || typeof window === "undefined") return;
  authListenerBound = true;
  window.addEventListener(AUTH_STATE_EVENT, (event) => {
    const detail = (event as CustomEvent<{ loggedIn?: boolean }>).detail;
    if (detail?.loggedIn === false) {
      resetSessionClientCache();
    }
  });
}

function resolveFetch(fetchImpl?: typeof fetch): typeof fetch | undefined {
  return fetchImpl ?? (typeof fetch === "function" ? fetch : undefined);
}

function canUseSharedCache(opts: SessionFetchOptions): boolean {
  return opts.cookie === undefined && opts.fetchImpl === undefined;
}

export async function fetchSessionMe(opts: SessionFetchOptions = {}): Promise<SessionMeResult> {
  bindAuthStateListener();
  if (!hasLoggedInCookie(opts.cookie)) {
    return { ok: false, status: 0, member: null };
  }
  const fetchFn = resolveFetch(opts.fetchImpl);
  if (!fetchFn) {
    return { ok: false, status: 0, member: null };
  }

  const useCache = canUseSharedCache(opts);
  if (useCache && !opts.force && mePromise) {
    return mePromise;
  }
  const epoch = cacheEpoch;

  const run = async (): Promise<SessionMeResult> => {
    let res: Response;
    try {
      res = await fetchFn("/api/auth/me", {
        method: "GET",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
    } catch {
      if (useCache && epoch === cacheEpoch) mePromise = null;
      return { ok: false, status: 0, member: null };
    }

    if (res.status === 401) {
      resetSessionClientCache();
      if (opts.cookie === undefined) clearLoggedInCookie();
      return { ok: false, status: 401, member: null };
    }
    if (!res.ok) {
      if (useCache && epoch === cacheEpoch) mePromise = null;
      return { ok: false, status: res.status, member: null };
    }

    try {
      const payload = (await res.json()) as {
        member?: SessionMember;
        linked_providers?: unknown;
        configured_providers?: unknown;
        microsoft_account_type?: unknown;
      };
      const member = payload?.member ?? null;
      if (!member && useCache && epoch === cacheEpoch) mePromise = null;
      const linkedProviders = Array.isArray(payload?.linked_providers)
        ? payload.linked_providers.filter((p): p is string => typeof p === "string" && p.length > 0)
        : [];
      const configuredProviders: Record<string, boolean> = {};
      if (payload?.configured_providers && typeof payload.configured_providers === "object") {
        for (const [key, value] of Object.entries(payload.configured_providers as Record<string, unknown>)) {
          if (typeof value === "boolean") configuredProviders[key] = value;
        }
      }
      const microsoftAccountType: MicrosoftAccountType =
        payload?.microsoft_account_type === "work" || payload?.microsoft_account_type === "personal"
          ? payload.microsoft_account_type
          : null;
      return {
        ok: Boolean(member),
        status: res.status,
        member,
        linkedProviders,
        configuredProviders,
        microsoftAccountType,
      };
    } catch {
      if (useCache && epoch === cacheEpoch) mePromise = null;
      return { ok: false, status: res.status, member: null };
    }
  };

  const promise = run();
  if (useCache) mePromise = promise;
  return promise;
}

export async function fetchSessionQuests(opts: SessionFetchOptions = {}): Promise<SessionQuestsResult> {
  bindAuthStateListener();
  if (!hasLoggedInCookie(opts.cookie)) {
    return { ok: false, status: 0, quests: [], completedCount: 0, totalCount: 0 };
  }
  const fetchFn = resolveFetch(opts.fetchImpl);
  if (!fetchFn) {
    return { ok: false, status: 0, quests: [], completedCount: 0, totalCount: 0 };
  }

  const useCache = canUseSharedCache(opts);
  if (useCache && !opts.force && questsPromise) {
    return questsPromise;
  }
  const epoch = cacheEpoch;

  const run = async (): Promise<SessionQuestsResult> => {
    let res: Response;
    try {
      res = await fetchFn("/api/quests/list", {
        method: "GET",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
    } catch {
      if (useCache && epoch === cacheEpoch) questsPromise = null;
      return { ok: false, status: 0, quests: [], completedCount: 0, totalCount: 0 };
    }

    if (res.status === 401) {
      resetSessionClientCache();
      if (opts.cookie === undefined) clearLoggedInCookie();
      return { ok: false, status: 401, quests: [], completedCount: 0, totalCount: 0 };
    }
    if (!res.ok) {
      if (useCache && epoch === cacheEpoch) questsPromise = null;
      return { ok: false, status: res.status, quests: [], completedCount: 0, totalCount: 0 };
    }

    try {
      const payload = (await res.json()) as {
        quests?: SessionQuestEntry[];
        completed_count?: number;
        total_count?: number;
      };
      if (!Array.isArray(payload?.quests)) {
        if (useCache && epoch === cacheEpoch) questsPromise = null;
        return { ok: false, status: res.status, quests: [], completedCount: 0, totalCount: 0 };
      }
      const result: SessionQuestsResult = {
        ok: true,
        status: res.status,
        quests: payload.quests,
        completedCount:
          typeof payload.completed_count === "number"
            ? payload.completed_count
            : payload.quests.filter((q) => q.completed === true).length,
        totalCount:
          typeof payload.total_count === "number" ? payload.total_count : payload.quests.length,
      };
      if (useCache && epoch === cacheEpoch) cachedQuestsValue = result;
      return result;
    } catch {
      if (useCache && epoch === cacheEpoch) questsPromise = null;
      return { ok: false, status: res.status, quests: [], completedCount: 0, totalCount: 0 };
    }
  };

  const promise = run();
  if (useCache) questsPromise = promise;
  return promise;
}

export function markSessionQuestsCompleted(questIds: readonly string[]): void {
  const uniqueIds = [...new Set(questIds.filter((id) => typeof id === "string" && id.length > 0))];
  if (uniqueIds.length === 0) return;

  cacheEpoch += 1;
  if (cachedQuestsValue && cachedQuestsValue.ok) {
    const nowIso = new Date().toISOString();
    const idSet = new Set(uniqueIds);
    const seen = new Set<string>();
    const nextQuests = cachedQuestsValue.quests.map((q) => {
      seen.add(q.quest_id);
      if (idSet.has(q.quest_id) && !q.completed) {
        return { ...q, completed: true, completed_at: q.completed_at ?? nowIso };
      }
      return q;
    });
    for (const id of uniqueIds) {
      if (!seen.has(id)) {
        nextQuests.push({ quest_id: id, completed: true, completed_at: nowIso });
      }
    }
    const nextResult: SessionQuestsResult = {
      ok: true,
      status: 200,
      quests: nextQuests,
      completedCount: nextQuests.filter((q) => q.completed === true).length,
      totalCount: nextQuests.length,
    };
    cachedQuestsValue = nextResult;
    questsPromise = Promise.resolve(nextResult);
  } else {
    questsPromise = null;
    cachedQuestsValue = null;
  }

  if (typeof window !== "undefined" && typeof CustomEvent === "function") {
    window.dispatchEvent(new CustomEvent(QUESTS_UPDATED_EVENT, { detail: { questIds: uniqueIds } }));
  }
}
