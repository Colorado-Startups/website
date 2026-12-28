// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AUTH_STATE_EVENT } from "../../../src/components/ui/header/account-slot";
import {
  fetchSessionMe,
  fetchSessionQuests,
  markSessionQuestsCompleted,
  QUESTS_UPDATED_EVENT,
  resetSessionClientCache,
} from "../../../src/lib/auth/session-client";

describe("session-client shared per-page cache (#622)", () => {
  beforeEach(() => {
    resetSessionClientCache();
    document.cookie = "cs_logged_in=; Path=/; Max-Age=0";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetSessionClientCache();
  });

  it("makes 0 network calls when cs_logged_in=1 is absent", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const [me, quests] = await Promise.all([fetchSessionMe(), fetchSessionQuests()]);
    expect(me).toEqual({ ok: false, status: 0, member: null });
    expect(quests).toEqual({ ok: false, status: 0, quests: [], completedCount: 0, totalCount: 0 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("deduplicates concurrent and subsequent /api/auth/me and /api/quests/list calls", async () => {
    document.cookie = "cs_logged_in=1; Path=/";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return new Response(
          JSON.stringify({ member: { id: "m1", email: "founder@example.org", email_verified: true } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/quests/list") {
        return new Response(
          JSON.stringify({
            quests: [{ quest_id: "join_community", completed: true, completed_at: "2026-12-28T00:00:00Z" }],
            completed_count: 1,
            total_count: 21,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`unexpected fetch: ${url}`);
    });

    const [me1, me2, q1, q2] = await Promise.all([
      fetchSessionMe(),
      fetchSessionMe(),
      fetchSessionQuests(),
      fetchSessionQuests(),
    ]);
    const me3 = await fetchSessionMe();
    const q3 = await fetchSessionQuests();

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(me1.ok && me2.ok && me3.ok).toBe(true);
    expect(q1.ok && q2.ok && q3.ok).toBe(true);
    expect(q3.completedCount).toBe(1);
    expect(q3.totalCount).toBe(21);
  });

  it("updates cached quests and emits cs:quests-updated on markSessionQuestsCompleted", async () => {
    document.cookie = "cs_logged_in=1; Path=/";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          quests: [
            { quest_id: "join_community", completed: true, completed_at: "2026-12-28T00:00:00Z" },
            { quest_id: "complete_profile", completed: false, completed_at: null },
          ],
          completed_count: 1,
          total_count: 2,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const onUpdated = vi.fn();
    window.addEventListener(QUESTS_UPDATED_EVENT, onUpdated);

    const initial = await fetchSessionQuests();
    expect(initial.completedCount).toBe(1);

    markSessionQuestsCompleted(["complete_profile"]);
    expect(onUpdated).toHaveBeenCalledTimes(1);

    const updated = await fetchSessionQuests();
    expect(updated.completedCount).toBe(2);
    expect(updated.quests.find((q) => q.quest_id === "complete_profile")?.completed).toBe(true);

    window.removeEventListener(QUESTS_UPDATED_EVENT, onUpdated);
  });

  it("clears cache and broadcasts cs:auth-state on 401", async () => {
    document.cookie = "cs_logged_in=1; Path=/";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const onAuthState = vi.fn();
    window.addEventListener(AUTH_STATE_EVENT, onAuthState);

    const res = await fetchSessionQuests();
    expect(res.status).toBe(401);
    expect(res.ok).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(onAuthState).toHaveBeenCalledTimes(1);

    window.removeEventListener(AUTH_STATE_EVENT, onAuthState);
  });

  it("ignores stale in-flight /api/quests/list resolution after resetSessionClientCache", async () => {
    document.cookie = "cs_logged_in=1; Path=/";
    let resolveStale!: (r: Response) => void;
    const stalePromise = new Promise<Response>((r) => {
      resolveStale = r;
    });
    vi.spyOn(globalThis, "fetch")
      .mockReturnValueOnce(stalePromise)
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            quests: [{ quest_id: "complete_profile", completed: true, completed_at: "2026-12-28T00:00:00Z" }],
            completed_count: 1,
            total_count: 21,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const first = fetchSessionQuests();
    resetSessionClientCache();
    resolveStale(
      new Response(
        JSON.stringify({
          quests: [{ quest_id: "complete_profile", completed: false, completed_at: null }],
          completed_count: 0,
          total_count: 21,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    await first;

    const fresh = await fetchSessionQuests();
    expect(fresh.completedCount).toBe(1);
    expect(fresh.quests.find((q) => q.quest_id === "complete_profile")?.completed).toBe(true);
  });
});
