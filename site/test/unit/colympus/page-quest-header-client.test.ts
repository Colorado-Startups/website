// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { initPageQuestHeader } from "../../../src/components/colympus/page-quest-header.client";
import { resetSessionClientCache } from "../../../src/lib/auth/session-client";
import { GUEST_QUESTS_STORAGE_KEY } from "../../../src/lib/community/guest-quests";
import { activeWebglSlotCount } from "../../../src/lib/three/webgl-pool";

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
      data.set(key, value);
    },
  };
}

function makeHeaderDom(opts: { questId?: string; verification?: string } = {}) {
  const questAttrs = opts.questId
    ? `data-quest-id="${opts.questId}" data-quest-verification="${opts.verification ?? "self_report"}"`
    : "";
  const completeBtn =
    opts.questId && (opts.verification ?? "self_report") === "self_report"
      ? `<button type="button" data-pqh-complete>Mark Quest Complete</button>
         <p role="status" data-pqh-dialog-status></p>`
      : "";
  document.body.innerHTML = `
    <aside
      data-page-quest-header
      data-quest-route="leaderboards"
      data-quest-character="leaderbeard"
      data-quest-state="pending"
      ${questAttrs}
    >
      <button type="button" class="pqh-stage" data-quest-open data-quest-model="/art/quests/leaderbeard.glb">
        <span data-pqh-beacon>!</span>
        <span class="pqh-stage__pedestal"></span>
      </button>
      <span class="hall-badge" data-pqh-status hidden></span>
      <button type="button" class="pqh__open" data-quest-open>View Quest</button>
      <dialog id="pqh-dialog" data-quest-dialog hidden>
        <a href="/startups/" data-pqh-cta>Explore Startups</a>
        ${completeBtn}
        <a href="/account/#quests" data-pqh-all>All Quests</a>
        <button type="button" data-quest-close>Close</button>
      </dialog>
    </aside>
  `;
  const header = document.querySelector<HTMLElement>("[data-page-quest-header]")!;
  const stage = document.querySelector<HTMLElement>(".pqh-stage")!;
  const openBtn = document.querySelector<HTMLButtonElement>(".pqh__open")!;
  const closeBtn = document.querySelector<HTMLButtonElement>("[data-quest-close]")!;
  const completeButton = document.querySelector<HTMLButtonElement>("[data-pqh-complete]");
  const dialog = document.querySelector<HTMLDialogElement>("[data-quest-dialog]")!;
  return { header, stage, openBtn, closeBtn, completeButton, dialog };
}

describe("initPageQuestHeader", () => {
  beforeEach(() => {
    resetSessionClientCache();
  });

  afterEach(() => {
    document.body.innerHTML = "";
    window.history.replaceState({}, "", "/");
    vi.restoreAllMocks();
  });

  it("opens and closes the parchment dialog, handles Escape, and creates/evicts the 3D canvas lazily", async () => {
    const { header, stage, openBtn, closeBtn, dialog } = makeHeaderDom({
      questId: "explore_leaderboards",
      verification: "self_report",
    });

    const ctrl = {
      setPointer: vi.fn(),
      greet: vi.fn(),
      setVisible: vi.fn(),
      dispose: vi.fn(),
    };
    const mountQuestStage3D = vi.fn().mockResolvedValue(ctrl);
    const loadStage3D = vi.fn().mockResolvedValue({ mountQuestStage3D });
    let observerCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;
    const createObserver = (cb: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void) => {
      observerCb = cb;
      return {
        observe: vi.fn(),
        unobserve: vi.fn(),
        disconnect: vi.fn(),
      };
    };

    const cleanup = initPageQuestHeader(document, {
      cookie: "",
      storage: makeMemoryStorage(),
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver,
      loadStage3D,
    });

    // No <canvas> in SSR HTML and no 3D boot before intersection.
    expect(stage.querySelector("canvas")).toBeNull();
    expect(loadStage3D).not.toHaveBeenCalled();

    observerCb!([{ target: stage, isIntersecting: true }]);
    await vi.waitFor(() => {
      expect(mountQuestStage3D).toHaveBeenCalledTimes(1);
    });
    expect(stage.querySelector("canvas.pqh-stage__canvas")).not.toBeNull();
    expect(stage.dataset.quest3dReady).toBe("true");
    expect(activeWebglSlotCount()).toBe(1);

    openBtn.click();
    expect(dialog.hidden).toBe(false);
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(ctrl.greet).toHaveBeenCalledTimes(1);

    dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(dialog.hidden).toBe(true);
    expect(dialog.hasAttribute("open")).toBe(false);

    openBtn.click();
    closeBtn.click();
    expect(dialog.hidden).toBe(true);

    cleanup();
    expect(ctrl.dispose).toHaveBeenCalledTimes(1);
    expect(stage.querySelector("canvas")).toBeNull();
    expect(activeWebglSlotCount()).toBe(0);
    expect(header.dataset.pqhInit).toBeUndefined();
  });

  it("persists self_report completion locally for guests with zero Worker fetch calls", async () => {
    const { header, completeButton } = makeHeaderDom({
      questId: "explore_leaderboards",
      verification: "self_report",
    });
    const storage = makeMemoryStorage();
    const fetchImpl = vi.fn();

    const cleanup = initPageQuestHeader(document, {
      cookie: "",
      storage,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => false,
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    completeButton!.click();
    await vi.waitFor(() => {
      expect(header.dataset.questState).toBe("saved-local");
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(JSON.parse(storage.getItem(GUEST_QUESTS_STORAGE_KEY) ?? "{}")).toEqual({
      unbound: ["explore_leaderboards"],
      bound: {},
    });
    expect(header.querySelector("[data-pqh-beacon]")?.textContent).toBe("\u2713");
    expect(header.querySelector("[data-pqh-status]")?.textContent).toBe("Saved on device");
    cleanup();
  });

  it("hydrates completed quests and posts /api/quests/complete when signed in", async () => {
    const { header, completeButton } = makeHeaderDom({
      questId: "explore_leaderboards",
      verification: "self_report",
    });
    const storage = makeMemoryStorage();
    const fetchImpl = vi.fn().mockImplementation((url: string) => {
      if (url === "/api/quests/list") {
        return Promise.resolve(
          new Response(JSON.stringify({ quests: [], completed_count: 0, total_count: 21 }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );
      }
      if (url === "/api/quests/complete") {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );
      }
      return Promise.reject(new Error(`Unexpected URL: ${url}`));
    });

    const cleanup = initPageQuestHeader(document, {
      cookie: "cs_logged_in=1",
      storage,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => false,
    });

    await vi.waitFor(() => {
      expect(fetchImpl).toHaveBeenCalledWith("/api/quests/list", expect.anything());
    });

    completeButton!.click();
    await vi.waitFor(() => {
      expect(header.dataset.questState).toBe("completed");
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      "/api/quests/complete",
      expect.objectContaining({
        method: "POST",
        keepalive: true,
        body: JSON.stringify({ quest_id: "explore_leaderboards" }),
      }),
    );
    expect(header.querySelector("[data-pqh-beacon]")?.textContent).toBe("\u2713");
    expect(header.querySelector("[data-pqh-status]")?.textContent).toBe("Completed");
    cleanup();
  });

  it("clears data-quest3d-ready when scrolled offscreen mid-GLB-load", async () => {
    const { stage } = makeHeaderDom({ questId: "explore_leaderboards", verification: "self_report" });
    const ctrl = {
      setPointer: vi.fn(),
      greet: vi.fn(),
      setVisible: vi.fn(),
      dispose: vi.fn(),
    };
    let resolveMount: ((c: typeof ctrl) => void) | null = null;
    const mountQuestStage3D = vi.fn().mockImplementation(
      (container: HTMLElement) =>
        new Promise<typeof ctrl>((resolve) => {
          // Mirror createStageLifecycle setting quest3dReady synchronously inside mount.
          container.dataset.quest3dReady = "true";
          resolveMount = resolve;
        }),
    );
    const loadStage3D = vi.fn().mockResolvedValue({ mountQuestStage3D });
    let observerCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;

    const cleanup = initPageQuestHeader(document, {
      cookie: "",
      storage: makeMemoryStorage(),
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: (cb) => {
        observerCb = cb;
        return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
      },
      loadStage3D,
    });

    observerCb!([{ target: stage, isIntersecting: true }]);
    await vi.waitFor(() => {
      expect(mountQuestStage3D).toHaveBeenCalledTimes(1);
    });
    expect(stage.dataset.quest3dReady).toBe("true");

    // Scroll offscreen before mount resolves.
    observerCb!([{ target: stage, isIntersecting: false }]);
    resolveMount!(ctrl);
    await vi.waitFor(() => {
      expect(ctrl.dispose).toHaveBeenCalledTimes(1);
    });
    expect(stage.dataset.quest3dReady).toBeUndefined();
    expect(stage.querySelector("canvas")).toBeNull();
    cleanup();
  });

  it("suppresses greet transform when prefers-reduced-motion: reduce is active", () => {
    const { stage, openBtn } = makeHeaderDom({ questId: "explore_leaderboards", verification: "self_report" });
    const cleanup = initPageQuestHeader(document, {
      cookie: "",
      storage: makeMemoryStorage(),
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => false,
    });

    openBtn.click();
    expect(stage.dataset.questGreet).toBeUndefined();
    cleanup();
  });

  it("keeps navigation CTA separate from self-report completion", async () => {
    const { header } = makeHeaderDom({ questId: "explore_leaderboards", verification: "self_report" });
    const storage = makeMemoryStorage();
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ quests: [], completed_count: 0, total_count: 21 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const cleanup = initPageQuestHeader(document, {
      cookie: "cs_logged_in=1",
      storage,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => false,
    });
    await vi.waitFor(() => {
      expect(fetchImpl).toHaveBeenCalledWith("/api/quests/list", expect.anything());
    });
    fetchImpl.mockClear();

    const cta = header.querySelector<HTMLAnchorElement>("[data-pqh-cta]")!;
    cta.addEventListener("click", (e) => e.preventDefault());
    cta.click();

    expect(header.dataset.questState).toBe("pending");
    expect(storage.getItem(GUEST_QUESTS_STORAGE_KEY)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalledWith("/api/quests/complete", expect.anything());
    cleanup();
  });

  it("closes the modal when clicking All Quests on /account/", () => {
    const { header, openBtn, dialog } = makeHeaderDom({ questId: "claim_profile", verification: "server_action" });
    window.history.replaceState({}, "", "/account/");
    const cleanup = initPageQuestHeader(document, {
      cookie: "",
      storage: makeMemoryStorage(),
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => false,
    });

    openBtn.click();
    expect(dialog.hidden).toBe(false);

    const allLink = header.querySelector<HTMLAnchorElement>("[data-pqh-all]")!;
    allLink.addEventListener("click", (e) => e.preventDefault());
    allLink.click();

    expect(dialog.hidden).toBe(true);
    expect(dialog.hasAttribute("open")).toBe(false);
    cleanup();
  });
});
