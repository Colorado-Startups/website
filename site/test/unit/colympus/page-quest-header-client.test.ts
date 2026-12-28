// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { initPageQuestHeader } from "../../../src/components/colympus/page-quest-header.client";
import { resetSessionClientCache } from "../../../src/lib/auth/session-client";
import { activeWebglSlotCount } from "../../../src/lib/three/webgl-pool";

function makeHeaderDom(opts: { questId?: string; ctaHref?: string; ctaLabel?: string } = {}) {
  const questAttrs = opts.questId
    ? `data-quest-id="${opts.questId}" data-quest-verification="server_action"`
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
        <button type="button" class="pqh-parchment__close" data-quest-close aria-label="Close quest dialog">
          <span aria-hidden="true">&times;</span>
        </button>
        <div class="pqh-parchment__buttons">
          <a href="${opts.ctaHref ?? "/api/quests/go/explore_leaderboards?target=startups"}" data-pqh-cta>${opts.ctaLabel ?? "Explore Startups"}</a>
        </div>
        <p role="status" data-pqh-dialog-status hidden></p>
      </dialog>
    </aside>
  `;
  const header = document.querySelector<HTMLElement>("[data-page-quest-header]")!;
  const stage = document.querySelector<HTMLElement>(".pqh-stage")!;
  const openBtn = document.querySelector<HTMLButtonElement>(".pqh__open")!;
  const closeBtn = document.querySelector<HTMLButtonElement>("[data-quest-close]")!;
  const dialog = document.querySelector<HTMLDialogElement>("[data-quest-dialog]")!;
  return { header, stage, openBtn, closeBtn, dialog };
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

  it("opens and closes the parchment dialog with the top-right close button or Escape, and lazily mounts/evicts 3D canvas", async () => {
    const { header, stage, openBtn, closeBtn, dialog } = makeHeaderDom({
      questId: "explore_leaderboards",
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
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver,
      loadStage3D,
    });

    expect(stage.querySelector("canvas")).toBeNull();
    expect(loadStage3D).not.toHaveBeenCalled();
    expect(header.querySelector("[data-pqh-complete]")).toBeNull();
    expect(header.querySelector("[data-pqh-all]")).toBeNull();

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

  it("makes zero API calls for guests and never posts /api/quests/complete", async () => {
    const { header } = makeHeaderDom({ questId: "explore_leaderboards" });
    const fetchImpl = vi.fn();

    const cleanup = initPageQuestHeader(document, {
      cookie: "",
      fetchImpl: fetchImpl as unknown as typeof fetch,
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => false,
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    const cta = header.querySelector<HTMLAnchorElement>("[data-pqh-cta]")!;
    cta.addEventListener("click", (e) => e.preventDefault());
    cta.click();

    expect(header.dataset.questState).toBe("pending");
    expect(fetchImpl).not.toHaveBeenCalled();
    cleanup();
  });

  it("hydrates server-verified completion status when signed in without exposing manual completion", async () => {
    const { header } = makeHeaderDom({ questId: "explore_leaderboards" });
    const fetchImpl = vi.fn().mockImplementation((url: string) => {
      if (url === "/api/quests/list") {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              quests: [{ quest_id: "explore_leaderboards", completed: true, completed_at: "2026-12-28T00:00:00Z" }],
              completed_count: 1,
              total_count: 21,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      return Promise.reject(new Error(`Unexpected URL: ${url}`));
    });

    const cleanup = initPageQuestHeader(document, {
      cookie: "cs_logged_in=1",
      fetchImpl: fetchImpl as unknown as typeof fetch,
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => false,
    });

    await vi.waitFor(() => {
      expect(header.dataset.questState).toBe("completed");
    });
    expect(fetchImpl).toHaveBeenCalledWith("/api/quests/list", expect.anything());
    expect(fetchImpl).not.toHaveBeenCalledWith("/api/quests/complete", expect.anything());
    expect(header.querySelector("[data-pqh-beacon]")?.textContent).toBe("\u2713");
    expect(header.querySelector("[data-pqh-status]")?.textContent).toBe("Completed");
    expect(header.querySelector<HTMLElement>("[data-pqh-dialog-status]")?.hidden).toBe(false);
    cleanup();
  });

  it("clears data-quest3d-ready when scrolled offscreen mid-GLB-load", async () => {
    const { stage } = makeHeaderDom({ questId: "explore_leaderboards" });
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
          container.dataset.quest3dReady = "true";
          resolveMount = resolve;
        }),
    );
    const loadStage3D = vi.fn().mockResolvedValue({ mountQuestStage3D });
    let observerCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;

    const cleanup = initPageQuestHeader(document, {
      cookie: "",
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
    const { stage, openBtn } = makeHeaderDom({ questId: "explore_leaderboards" });
    const cleanup = initPageQuestHeader(document, {
      cookie: "",
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => false,
    });

    openBtn.click();
    expect(stage.dataset.questGreet).toBeUndefined();
    cleanup();
  });

  it("closes the modal when clicking an in-page hash CTA on /account/", () => {
    const { header, openBtn, dialog } = makeHeaderDom({
      questId: "claim_profile",
      ctaHref: "#quests",
      ctaLabel: "Open Quests Tab",
    });
    window.history.replaceState({}, "", "/account/");
    const cleanup = initPageQuestHeader(document, {
      cookie: "",
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => false,
    });

    openBtn.click();
    expect(dialog.hidden).toBe(false);

    const cta = header.querySelector<HTMLAnchorElement>("[data-pqh-cta]")!;
    cta.addEventListener("click", (e) => e.preventDefault());
    cta.click();

    expect(dialog.hidden).toBe(true);
    expect(dialog.hasAttribute("open")).toBe(false);
    cleanup();
  });
});
