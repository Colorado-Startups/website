// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { initCharacterNpcs } from "../../../src/components/colympus/npc-stage.client";
import { initHomeQuestBands } from "../../../src/components/home/home-quest-band.client";
import {
  bindGuestQuestsToEmail,
  clearGuestQuests,
  GUEST_QUESTS_STORAGE_KEY,
  GUEST_SYNCABLE_QUEST_IDS,
  hashEmailForGuestQuests,
  persistGuestQuest,
  readGuestQuests,
  saveGuestQuest,
  syncGuestQuestsToAccount,
} from "../../../src/lib/community/guest-quests";
import { QUEST_CATALOG } from "../../../src/lib/community/quests-catalog";
import {
  activeWebglSlotCount,
  MAX_ACTIVE_WEBGL_CONTEXTS,
  resetWebglPoolForTests,
} from "../../../src/lib/three/webgl-pool";
import { VALID_QUEST_IDS } from "../../../worker/lib/auth";

const BAND_IDS = [
  "explore_resources",
  "explore_perks",
  "explore_events",
  "join_linkedin_group",
  "explore_credit_programs",
  "connect_mcp",
] as const;

function makeBandsDom(): Document {
  const html = BAND_IDS.map(
    (id) => `<section data-home-quest-band="${id}" data-quest-state="pending">
      <dialog><a href="/example/${id}/" class="btn btn--gold npc-parchment__accept" data-home-quest-cta="${id}">Accept Quest</a></dialog>
      <span class="hall-badge" data-home-quest-status="${id}" hidden></span>
      <a href="/example/${id}/" class="btn btn--gold hq-band__cta" data-home-quest-cta="${id}">Start Quest</a>
      <p data-home-quest-note="${id}" role="status"></p>
    </section>`,
  ).join("");
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  // Prevent jsdom "Not implemented: navigation" noise during synthetic anchor clicks.
  for (const a of doc.querySelectorAll<HTMLAnchorElement>("a[data-home-quest-cta]")) {
    a.addEventListener("click", (event) => event.preventDefault());
  }
  return doc;
}

function makeMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    key(index: number) {
      return [...data.keys()][index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    },
  };
}

describe("quest catalog and guest sync ID parity", () => {
  it("matches VALID_QUEST_IDS across GUEST_SYNCABLE_QUEST_IDS and QUEST_CATALOG", () => {
    expect([...GUEST_SYNCABLE_QUEST_IDS]).toEqual([...VALID_QUEST_IDS]);
    const catalogIds = QUEST_CATALOG.map((q) => q.id).sort();
    expect(catalogIds).toEqual([...VALID_QUEST_IDS].sort());
  });
});

describe("guest-quests localStorage helper and syncGuestQuestsToAccount", () => {
  it("deduplicates valid quest IDs and ignores invalid entries", () => {
    const store = makeMemoryStorage();
    expect(readGuestQuests(store)).toEqual([]);
    store.setItem(
      GUEST_QUESTS_STORAGE_KEY,
      JSON.stringify(["explore_perks", "invalid_id", 42, "explore_perks", "join_linkedin_group"]),
    );
    expect(readGuestQuests(store)).toEqual(["explore_perks", "join_linkedin_group"]);
    saveGuestQuest("explore_events", store);
    saveGuestQuest("bogus", store);
    expect(readGuestQuests(store)).toEqual(["explore_perks", "join_linkedin_group", "explore_events"]);
    clearGuestQuests(store);
    expect(store.getItem(GUEST_QUESTS_STORAGE_KEY)).toBeNull();
  });

  it("makes zero network calls when empty or logged out without ignoreCookieHint", async () => {
    const store = makeMemoryStorage();
    const fetchImpl = vi.fn();
    expect(await syncGuestQuestsToAccount({ storage: store, fetchImpl: fetchImpl as typeof fetch, cookie: "cs_logged_in=1" })).toEqual({
      synced: [],
      failed: [],
    });
    expect(fetchImpl).not.toHaveBeenCalled();

    saveGuestQuest("explore_perks", store);
    expect(await syncGuestQuestsToAccount({ storage: store, fetchImpl: fetchImpl as typeof fetch, cookie: "" })).toEqual({
      synced: [],
      failed: [],
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("syncs with ignoreCookieHint during login/signup and drops permanently invalid 400 IDs", async () => {
    const store = makeMemoryStorage();
    saveGuestQuest("explore_perks", store);
    saveGuestQuest("explore_events", store);
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { quest_id?: string };
      if (body.quest_id === "explore_perks") return new Response("{}", { status: 200 });
      return new Response("{}", { status: 400 });
    });
    const res = await syncGuestQuestsToAccount({
      storage: store,
      fetchImpl: fetchImpl as typeof fetch,
      ignoreCookieHint: true,
    });
    expect(res).toEqual({ synced: ["explore_perks"], failed: [] });
    expect(readGuestQuests(store)).toEqual([]);
  });

  it("preserves unsynced IDs on 401 and stops immediately, and keeps transient 500 failures", async () => {
    const store401 = makeMemoryStorage();
    saveGuestQuest("explore_resources", store401);
    saveGuestQuest("explore_perks", store401);
    const fetch401 = vi.fn(async () => new Response("{}", { status: 401 }));
    const res401 = await syncGuestQuestsToAccount({
      storage: store401,
      fetchImpl: fetch401 as typeof fetch,
      cookie: "cs_logged_in=1",
    });
    expect(fetch401).toHaveBeenCalledTimes(1);
    expect(res401).toEqual({ synced: [], failed: ["explore_resources", "explore_perks"], unauthorized: true });
    expect(readGuestQuests(store401)).toEqual(["explore_resources", "explore_perks"]);

    const store500 = makeMemoryStorage();
    saveGuestQuest("explore_resources", store500);
    saveGuestQuest("explore_perks", store500);
    const fetch500 = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { quest_id?: string };
      return new Response("{}", { status: body.quest_id === "explore_resources" ? 200 : 500 });
    });
    const res500 = await syncGuestQuestsToAccount({
      storage: store500,
      fetchImpl: fetch500 as typeof fetch,
      cookie: "cs_logged_in=1",
    });
    expect(res500).toEqual({ synced: ["explore_resources"], failed: ["explore_perks"] });
    expect(readGuestQuests(store500)).toEqual(["explore_perks"]);
  });

  it("binds submitted guest quests to email SHA-256 hash in one atomic record so another account never replays them", async () => {
    const store = makeMemoryStorage();
    const setItemSpy = vi.spyOn(store, "setItem");
    saveGuestQuest("explore_perks", store);
    saveGuestQuest("join_linkedin_group", store);
    setItemSpy.mockClear();

    const bound = await bindGuestQuestsToEmail("Sam@Example.org", ["explore_perks", "join_linkedin_group"], store);
    expect(bound).toBe(true);
    expect(setItemSpy).toHaveBeenCalledTimes(1);
    expect(setItemSpy).toHaveBeenCalledWith(GUEST_QUESTS_STORAGE_KEY, expect.any(String));
    expect(readGuestQuests(store)).toEqual([]);
    const rawRecord = store.getItem(GUEST_QUESTS_STORAGE_KEY) ?? "";
    expect(rawRecord).not.toContain("sam@example.org");
    expect(rawRecord).not.toContain("Sam@Example.org");

    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    // Different user signs in -> 0 network calls, Sam's quests untouched.
    const alexRes = await syncGuestQuestsToAccount({
      storage: store,
      email: "alex@example.org",
      ignoreCookieHint: true,
      fetchImpl: fetchImpl as typeof fetch,
    });
    expect(alexRes).toEqual({ synced: [], failed: [] });
    expect(fetchImpl).not.toHaveBeenCalled();

    // Unspecified email -> 0 network calls, Sam's quests untouched.
    const anonEmailRes = await syncGuestQuestsToAccount({
      storage: store,
      ignoreCookieHint: true,
      fetchImpl: fetchImpl as typeof fetch,
    });
    expect(anonEmailRes).toEqual({ synced: [], failed: [] });
    expect(fetchImpl).not.toHaveBeenCalled();

    // Sam signs in -> both quests sync and single storage key is removed.
    const samRes = await syncGuestQuestsToAccount({
      storage: store,
      email: "sam@example.org",
      ignoreCookieHint: true,
      fetchImpl: fetchImpl as typeof fetch,
    });
    expect(samRes).toEqual({ synced: ["explore_perks", "join_linkedin_group"], failed: [] });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(store.getItem(GUEST_QUESTS_STORAGE_KEY)).toBeNull();
  });

  it("retries once keeping only the current email hash when quota is tight, and never replays on total failure", async () => {
    // Tight quota: fail when writing more than one bound identity, succeed on pruned retry.
    const tightStore = makeMemoryStorage();
    const otherHash = (await hashEmailForGuestQuests("other@example.org"))!;
    const samHash = (await hashEmailForGuestQuests("sam@example.org"))!;
    tightStore.setItem(
      GUEST_QUESTS_STORAGE_KEY,
      JSON.stringify({
        unbound: ["explore_events"],
        bound: { [otherHash]: ["explore_resources"] },
      }),
    );
    const origSetItem = tightStore.setItem.bind(tightStore);
    let tightAttempts = 0;
    tightStore.setItem = (key: string, value: string) => {
      tightAttempts += 1;
      const parsed = JSON.parse(value) as { bound?: Record<string, string[]> };
      if (Object.keys(parsed.bound ?? {}).length > 1) {
        throw new Error("QuotaExceededError");
      }
      origSetItem(key, value);
    };

    const retried = await bindGuestQuestsToEmail("sam@example.org", ["explore_events"], tightStore);
    expect(retried).toBe(true);
    expect(tightAttempts).toBe(2);
    const saved = JSON.parse(tightStore.getItem(GUEST_QUESTS_STORAGE_KEY) ?? "{}") as {
      unbound: string[];
      bound: Record<string, string[]>;
    };
    expect(saved.unbound).toEqual([]);
    expect(Object.keys(saved.bound)).toEqual([samHash]);
    expect(saved.bound[samHash]).toEqual(["explore_events"]);

    // Total failure: binding fails and drops submitted ID from unbound so another account cannot replay it.
    const failingStore = makeMemoryStorage();
    saveGuestQuest("explore_perks", failingStore);
    const origFailSet = failingStore.setItem.bind(failingStore);
    const origFailRemove = failingStore.removeItem.bind(failingStore);
    let failCount = 0;
    failingStore.setItem = (key: string, value: string) => {
      failCount += 1;
      if (failCount === 1) {
        throw new Error("QuotaExceededError");
      }
      origFailSet(key, value);
    };
    failingStore.removeItem = (key: string) => {
      origFailRemove(key);
    };

    const failed = await bindGuestQuestsToEmail("sam@example.org", ["explore_perks"], failingStore);
    expect(failed).toBe(false);
    expect(readGuestQuests(failingStore)).toEqual([]);
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    expect(
      await syncGuestQuestsToAccount({
        storage: failingStore,
        email: "other@example.org",
        ignoreCookieHint: true,
        fetchImpl: fetchImpl as typeof fetch,
      }),
    ).toEqual({ synced: [], failed: [] });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reports persisted: false when localStorage is blocked or throws", () => {
    const throwingStore: Storage = {
      ...makeMemoryStorage(),
      setItem() {
        throw new Error("QuotaExceededError");
      },
    };
    expect(persistGuestQuest("explore_perks", null)).toEqual({ quests: ["explore_perks"], persisted: false });
    expect(persistGuestQuest("explore_perks", throwingStore)).toEqual({ quests: ["explore_perks"], persisted: false });
    expect(persistGuestQuest("invalid_id", makeMemoryStorage()).persisted).toBe(false);
  });

  it("preserves a quest saved while bindGuestQuestsToEmail awaits the email hash", async () => {
    const store = makeMemoryStorage();
    saveGuestQuest("explore_perks", store);

    const origDigest = globalThis.crypto.subtle.digest.bind(globalThis.crypto.subtle);
    let releaseDigest!: () => void;
    const digestGate = new Promise<void>((resolve) => {
      releaseDigest = resolve;
    });
    const digestSpy = vi
      .spyOn(globalThis.crypto.subtle, "digest")
      .mockImplementation(async (algorithm, data) => {
        await digestGate;
        return origDigest(algorithm, data);
      });

    try {
      const bindPromise = bindGuestQuestsToEmail("sam@example.org", ["explore_perks"], store);
      // Save another quest while hashing is pending.
      saveGuestQuest("explore_events", store);
      releaseDigest();
      expect(await bindPromise).toBe(true);
    } finally {
      digestSpy.mockRestore();
    }

    expect(readGuestQuests(store)).toEqual(["explore_events"]);
    const samHash = (await hashEmailForGuestQuests("sam@example.org"))!;
    const raw = JSON.parse(store.getItem(GUEST_QUESTS_STORAGE_KEY) ?? "{}") as {
      unbound: string[];
      bound: Record<string, string[]>;
    };
    expect(raw.unbound).toEqual(["explore_events"]);
    expect(raw.bound[samHash]).toEqual(["explore_perks"]);
  });
});

describe("initHomeQuestBands", () => {
  it("handles guest mode with zero network calls and persists saved-local across reload", async () => {
    const store = makeMemoryStorage();
    const fetchImpl = vi.fn();
    const doc1 = makeBandsDom();
    const cleanup1 = await initHomeQuestBands(doc1, {
      cookie: "",
      storage: store,
      fetchImpl: fetchImpl as typeof fetch,
    });

    const cta = doc1.querySelector<HTMLAnchorElement>('[data-home-quest-cta="explore_perks"]')!;
    cta.click();
    await Promise.resolve();

    expect(doc1.querySelector('[data-home-quest-band="explore_credit_programs"]')?.getAttribute("data-quest-state")).toBe("pending");

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(readGuestQuests(store)).toEqual(["explore_perks"]);
    expect(doc1.querySelector('[data-home-quest-band="explore_perks"]')?.getAttribute("data-quest-state")).toBe("saved-local");
    expect(doc1.querySelector<HTMLElement>('[data-home-quest-status="explore_perks"]')?.hidden).toBe(false);
    expect(doc1.querySelector('[data-home-quest-status="explore_perks"]')?.textContent).toBe("Saved on device");
    expect(doc1.querySelector('[data-home-quest-status="explore_perks"]')?.className).toBe("hall-badge hall-badge--gold");

    const progCta = doc1.querySelector<HTMLAnchorElement>('[data-home-quest-cta="explore_credit_programs"]')!;
    progCta.click();
    await Promise.resolve();
    expect(readGuestQuests(store)).toEqual(["explore_perks", "explore_credit_programs"]);
    expect(doc1.querySelector('[data-home-quest-band="explore_credit_programs"]')?.getAttribute("data-quest-state")).toBe("saved-local");

    const mcpCta = doc1.querySelector<HTMLAnchorElement>('[data-home-quest-cta="connect_mcp"]')!;
    mcpCta.click();
    await Promise.resolve();

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(readGuestQuests(store)).toEqual(["explore_perks", "explore_credit_programs", "connect_mcp"]);
    expect(doc1.querySelector('[data-home-quest-band="connect_mcp"]')?.getAttribute("data-quest-state")).toBe("saved-local");
    expect(doc1.querySelector('[data-home-quest-status="connect_mcp"]')?.textContent).toBe("Saved on device");
    cleanup1();

    const doc2 = makeBandsDom();
    const cleanup2 = await initHomeQuestBands(doc2, {
      cookie: "",
      storage: store,
      fetchImpl: fetchImpl as typeof fetch,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(doc2.querySelector('[data-home-quest-band="explore_perks"]')?.getAttribute("data-quest-state")).toBe("saved-local");
    expect(doc2.querySelector('[data-home-quest-band="explore_credit_programs"]')?.getAttribute("data-quest-state")).toBe("saved-local");
    expect(doc2.querySelector('[data-home-quest-band="connect_mcp"]')?.getAttribute("data-quest-state")).toBe("saved-local");
    cleanup2();
  });

  it("syncs guest quests on signed-in load, fetches /api/quests/list once, and handles click/401/429", async () => {
    const store = makeMemoryStorage();
    saveGuestQuest("join_linkedin_group", store);
    const completed = new Set<string>(["explore_resources"]);

    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/quests/complete") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { quest_id: string };
        if (body.quest_id === "explore_events") return new Response("{}", { status: 429 });
        if (body.quest_id === "explore_perks") return new Response("{}", { status: 401 });
        completed.add(body.quest_id);
        return new Response(JSON.stringify({ ok: true, quest_id: body.quest_id }), { status: 200 });
      }
      if (url === "/api/quests/list") {
        return new Response(
          JSON.stringify({
            quests: BAND_IDS.map((id) => ({
              quest_id: id,
              completed: completed.has(id),
              completed_at: completed.has(id) ? "2026-12-24T00:00:00Z" : null,
            })),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("{}", { status: 404 });
    });

    const doc = makeBandsDom();
    const cleanup = await initHomeQuestBands(doc, {
      cookie: "cs_logged_in=1",
      storage: store,
      fetchImpl: fetchImpl as typeof fetch,
    });

    expect(fetchImpl.mock.calls.filter(([u]) => u === "/api/quests/list")).toHaveLength(1);
    expect(readGuestQuests(store)).toEqual([]);
    expect(doc.querySelector('[data-home-quest-band="explore_resources"]')?.getAttribute("data-quest-state")).toBe("completed");
    expect(doc.querySelector('[data-home-quest-band="join_linkedin_group"]')?.getAttribute("data-quest-state")).toBe("completed");
    expect(doc.querySelector<HTMLElement>('[data-home-quest-status="join_linkedin_group"]')?.hidden).toBe(false);
    expect(doc.querySelector('[data-home-quest-status="join_linkedin_group"]')?.textContent).toBe("Completed");
    expect(doc.querySelector('[data-home-quest-status="join_linkedin_group"]')?.className).toBe("hall-badge hall-badge--pine");

    // 429 transient error shows retry note and leaves band pending.
    const eventsCta = doc.querySelector<HTMLAnchorElement>('[data-home-quest-cta="explore_events"]')!;
    eventsCta.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(doc.querySelector('[data-home-quest-band="explore_events"]')?.getAttribute("data-quest-state")).toBe("pending");
    expect(doc.querySelector('[data-home-quest-note="explore_events"]')?.textContent).toContain("Too many attempts");

    const eventsPost = fetchImpl.mock.calls.find(
      ([u, init]) => u === "/api/quests/complete" && String(init?.body ?? "").includes("explore_events"),
    );
    expect(eventsPost?.[1]?.keepalive).toBe(true);

    // 401 falls back to localStorage saved-local.
    const perksCta = doc.querySelector<HTMLAnchorElement>('[data-home-quest-cta="explore_perks"]')!;
    perksCta.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(readGuestQuests(store)).toEqual(["explore_perks"]);
    expect(doc.querySelector('[data-home-quest-band="explore_perks"]')?.getAttribute("data-quest-state")).toBe("saved-local");

    // connect_mcp completes cleanly via /api/quests/complete when signed in.
    const mcpCta = doc.querySelector<HTMLAnchorElement>('[data-home-quest-cta="connect_mcp"]')!;
    mcpCta.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(completed.has("connect_mcp")).toBe(true);
    expect(doc.querySelector('[data-home-quest-band="connect_mcp"]')?.getAttribute("data-quest-state")).toBe("completed");
    expect(doc.querySelector('[data-home-quest-status="connect_mcp"]')?.textContent).toBe("Completed");

    // Clicking an already-completed CTA sends no duplicate request.
    const callsBefore = fetchImpl.mock.calls.filter(([u]) => u === "/api/quests/complete").length;
    mcpCta.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchImpl.mock.calls.filter(([u]) => u === "/api/quests/complete").length).toBe(callsBefore);

    cleanup();
  });

  it("keeps band pending when browser storage is blocked on guest click or 401 fallback", async () => {
    const blockedStore: Storage = {
      ...makeMemoryStorage(),
      setItem() {
        throw new Error("SecurityError");
      },
    };

    const guestDoc = makeBandsDom();
    const guestCleanup = await initHomeQuestBands(guestDoc, {
      cookie: "",
      storage: blockedStore,
      fetchImpl: vi.fn() as typeof fetch,
    });
    const eventsCta = guestDoc.querySelector<HTMLAnchorElement>('[data-home-quest-cta="explore_events"]')!;
    eventsCta.click();
    await Promise.resolve();
    expect(guestDoc.querySelector('[data-home-quest-band="explore_events"]')?.getAttribute("data-quest-state")).toBe("pending");
    expect(guestDoc.querySelector<HTMLElement>('[data-home-quest-status="explore_events"]')?.hidden).toBe(true);
    expect(guestDoc.querySelector('[data-home-quest-note="explore_events"]')?.textContent).toContain("not saved");
    guestCleanup();

    const expiredDoc = makeBandsDom();
    const expiredCleanup = await initHomeQuestBands(expiredDoc, {
      cookie: "cs_logged_in=1",
      storage: blockedStore,
      fetchImpl: (async (url: string) =>
        url === "/api/quests/list"
          ? new Response(JSON.stringify({ quests: [] }), { status: 200 })
          : new Response("{}", { status: 401 })) as typeof fetch,
    });
    const perksCta = expiredDoc.querySelector<HTMLAnchorElement>('[data-home-quest-cta="explore_perks"]')!;
    perksCta.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(expiredDoc.querySelector('[data-home-quest-band="explore_perks"]')?.getAttribute("data-quest-state")).toBe("pending");
    expect(expiredDoc.querySelector('[data-home-quest-note="explore_perks"]')?.textContent).toContain("not saved");
    expiredCleanup();
  });

  it("records quest progress from dialog CTA clicks, shares the in-flight guard, and tracks middle-click only", async () => {
    // Guest dialog CTA click records locally.
    const guestStore = makeMemoryStorage();
    const guestDoc = makeBandsDom();
    const guestCleanup = await initHomeQuestBands(guestDoc, {
      cookie: "",
      storage: guestStore,
      fetchImpl: vi.fn() as typeof fetch,
    });
    const dialogCta = guestDoc.querySelector<HTMLAnchorElement>(
      '[data-home-quest-band="explore_events"] dialog [data-home-quest-cta="explore_events"]',
    )!;
    dialogCta.click();
    await Promise.resolve();
    expect(readGuestQuests(guestStore)).toEqual(["explore_events"]);
    expect(guestDoc.querySelector('[data-home-quest-band="explore_events"]')?.getAttribute("data-quest-state")).toBe("saved-local");

    // Right-click auxclick (button: 2) does not record progress.
    const rightClickCta = guestDoc.querySelector<HTMLAnchorElement>(
      '[data-home-quest-band="explore_perks"] .hq-band__cta',
    )!;
    rightClickCta.dispatchEvent(new MouseEvent("auxclick", { button: 2, bubbles: true, cancelable: true }));
    await Promise.resolve();
    expect(readGuestQuests(guestStore)).toEqual(["explore_events"]);
    expect(guestDoc.querySelector('[data-home-quest-band="explore_perks"]')?.getAttribute("data-quest-state")).toBe("pending");

    // Middle-click auxclick (button: 1) records progress.
    const middleClickCta = guestDoc.querySelector<HTMLAnchorElement>(
      '[data-home-quest-band="explore_credit_programs"] .hq-band__cta',
    )!;
    middleClickCta.dispatchEvent(new MouseEvent("auxclick", { button: 1, bubbles: true, cancelable: true }));
    await Promise.resolve();
    expect(readGuestQuests(guestStore)).toEqual(["explore_events", "explore_credit_programs"]);
    expect(guestDoc.querySelector('[data-home-quest-band="explore_credit_programs"]')?.getAttribute("data-quest-state")).toBe("saved-local");

    guestCleanup();

    // After cleanup, middle-clicking does not fire handlers.
    const afterCleanupCta = guestDoc.querySelector<HTMLAnchorElement>(
      '[data-home-quest-band="connect_mcp"] .hq-band__cta',
    )!;
    afterCleanupCta.dispatchEvent(new MouseEvent("auxclick", { button: 1, bubbles: true, cancelable: true }));
    await Promise.resolve();
    expect(readGuestQuests(guestStore)).toEqual(["explore_events", "explore_credit_programs"]);

    // Signed-in dialog CTA + band CTA share one in-flight guard per band.
    const signedStore = makeMemoryStorage();
    let resolveComplete!: (res: Response) => void;
    const fetchImpl = vi.fn(async (url: string) => {
      if (url === "/api/quests/list") {
        return new Response(JSON.stringify({ quests: [] }), { status: 200 });
      }
      return await new Promise<Response>((resolve) => {
        resolveComplete = resolve;
      });
    });
    const signedDoc = makeBandsDom();
    const signedCleanup = await initHomeQuestBands(signedDoc, {
      cookie: "cs_logged_in=1",
      storage: signedStore,
      fetchImpl: fetchImpl as typeof fetch,
    });
    const signedDialogCta = signedDoc.querySelector<HTMLAnchorElement>(
      '[data-home-quest-band="explore_perks"] dialog [data-home-quest-cta="explore_perks"]',
    )!;
    const signedBandCta = signedDoc.querySelector<HTMLAnchorElement>(
      '[data-home-quest-band="explore_perks"] .hq-band__cta',
    )!;
    signedDialogCta.click();
    signedBandCta.click();
    expect(fetchImpl.mock.calls.filter(([u]) => u === "/api/quests/complete")).toHaveLength(1);
    resolveComplete(new Response(JSON.stringify({ ok: true, quest_id: "explore_perks" }), { status: 200 }));
    await new Promise((r) => setTimeout(r, 0));
    expect(signedDoc.querySelector('[data-home-quest-band="explore_perks"]')?.getAttribute("data-quest-state")).toBe("completed");
    signedCleanup();
  });
});

describe("shared WebGL pool cap across all 9 homepage NPCs (including both Perkules, both Gameia, and Webseidon MCP)", () => {
  beforeEach(() => resetWebglPoolForTests());
  afterEach(() => resetWebglPoolForTests());

  it("never exceeds MAX_ACTIVE_WEBGL_CONTEXTS = 3 when scrolling through all 9 stages", async () => {
    expect(MAX_ACTIVE_WEBGL_CONTEXTS).toBe(3);
    const npcInstances = [
      ["gameia", "home-hero"],
      ["leaderbeard", "home-leaderbeard"],
      ["resourzeus", "home-resourzeus"],
      ["perkules", "home-perkules-perks"],
      ["calendriel", "home-calendriel"],
      ["linken", "home-linken"],
      ["perkules", "home-perkules-programs"],
      ["webseidon", "home-mcp"],
      ["gameia", "home-colympus"],
    ] as const;

    const doc = new DOMParser().parseFromString(
      `<div>
        ${npcInstances
          .map(
            ([slug, inst]) => `<div data-character-npc="${slug}" data-npc-instance="${inst}">
              <a data-npc-open data-npc-model="/art/quests/${slug}.glb"><canvas class="npc-stage__canvas"></canvas></a>
            </div>`,
          )
          .join("")}
      </div>`,
      "text/html",
    );

    const active = new Set<string>();
    let maxObserved = 0;
    const observers: Array<(entries: Array<{ target: Element; isIntersecting: boolean }>) => void> = [];
    const makeObserver = (cb: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void) => {
      observers.push(cb);
      return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
    };

    const disposeNpcs = initCharacterNpcs(doc, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: makeObserver,
      loadStage3D: async () => ({
        mountNpcStage3D: async (el: HTMLElement) => {
          const key = `npc:${el.closest("[data-npc-instance]")?.getAttribute("data-npc-instance")}`;
          el.dataset.npc3dReady = "true";
          active.add(key);
          maxObserved = Math.max(maxObserved, active.size);
          return {
            setPointer: vi.fn(),
            celebrate: vi.fn(),
            setVisible: vi.fn(),
            dispose: () => active.delete(key),
          };
        },
      }),
    });

    const stages = [...doc.querySelectorAll<HTMLElement>("[data-npc-model]")];
    const flush = async () => {
      for (let i = 0; i < 12; i += 1) await Promise.resolve();
    };

    for (let i = 0; i < stages.length; i += 1) {
      if (i > 0) {
        observers[0]!([{ target: stages[i - 1]!, isIntersecting: false }]);
      }
      observers[0]!([{ target: stages[i]!, isIntersecting: true }]);
      await flush();
      expect(maxObserved).toBeLessThanOrEqual(3);
      expect(activeWebglSlotCount()).toBeLessThanOrEqual(3);
    }

    // Both Gameia instances and Webseidon MCP intersecting at the same time stay within the 3-context cap.
    observers[0]!([{ target: stages[7]!, isIntersecting: true }]);
    observers[0]!([{ target: stages[0]!, isIntersecting: true }]);
    await flush();
    expect(maxObserved).toBeLessThanOrEqual(3);
    expect(active.size).toBe(3);
    expect(activeWebglSlotCount()).toBe(3);
    expect(active.has("npc:home-hero")).toBe(true);
    expect(active.has("npc:home-mcp")).toBe(true);
    expect(active.has("npc:home-colympus")).toBe(true);

    disposeNpcs();
    expect(active.size).toBe(0);
    expect(activeWebglSlotCount()).toBe(0);
  });
});
