// Lightweight CSP-safe client controller for /agents/.
// Zero static imports of `three` or 3D stage modules so up-front JS stays lean.
import { fetchSessionMe } from "../../lib/auth/session-client";
import { clearLoggedInCookie, hasLoggedInCookie } from "../ui/header/account-slot";
import { copyText } from "../kit/copy";

const VALID_TRACKS = new Set(["all", "build", "growth", "community"]);
const VALID_GOALS = new Set(["ship-audit", "runway", "audience", "ops-legal", "community"]);

function normalizeTrack(value: string | null | undefined): string {
  return value && VALID_TRACKS.has(value) ? value : "all";
}

function normalizeGoal(value: string | null | undefined): string | null {
  return value && VALID_GOALS.has(value) ? value : null;
}

function countLabel(visible: number, total: number, isFiltered: boolean): string {
  if (!isFiltered && visible === total) return `Showing all ${total} Hero Agents`;
  if (visible === 0) return `No Hero Agents match (0 of ${total})`;
  return `Showing ${visible} of ${total} Hero Agents`;
}

function findElementById(root: ParentNode, id: string): HTMLElement | null {
  const doc = root instanceof Document ? root : root.ownerDocument;
  const found = doc?.getElementById(id) ?? null;
  if (found && (root instanceof Document || root.contains(found))) return found;
  return null;
}

function selectAndCopy(doc: Document, source: HTMLElement): boolean {
  try {
    const win = doc.defaultView;
    const selection = win?.getSelection();
    if (!selection) return false;
    const range = doc.createRange();
    range.selectNodeContents(source);
    selection.removeAllRanges();
    selection.addRange(range);
    return typeof doc.execCommand === "function" ? doc.execCommand("copy") : false;
  } catch {
    return false;
  }
}

interface MotionQueryLike {
  matches: boolean;
  addEventListener?: (type: "change", listener: (e: { matches: boolean }) => void) => void;
  removeEventListener?: (type: "change", listener: (e: { matches: boolean }) => void) => void;
}

export interface AgentsPageDeps {
  matchMedia?: (query: string) => MotionQueryLike;
  search?: string;
  clipboard?: Pick<Clipboard, "writeText">;
}

/**
 * Wires interactive controls on /agents/:
 *   1. Instant search + track pills + founder goal chips + reset + count
 *   2. Global 3D motion pause toggle (replays pendingPromote on unpause)
 *   3. Per-card Colympus / Live MCP & CLI setup tab switchers
 *   4. 1-click Copy buttons with accessible status announcements
 *   5. Interactive Team Combo jump pills that un-filter and promote target 3D cards
 *   6. URL query initialization (?track=, ?goal=, ?q=) without touching hash links
 */
export function initAgentsPage(
  root: ParentNode = document,
  deps: AgentsPageDeps = {},
): () => void {
  const marker = root instanceof Document ? root.documentElement : (root as HTMLElement);
  if (!marker || marker.dataset.agentsPageReady === "true") return () => undefined;

  const explorer = root.querySelector<HTMLElement>("[data-agents-explorer]");
  const trackButtons = explorer
    ? [...explorer.querySelectorAll<HTMLButtonElement>("button[data-agents-track]")]
    : [];
  const goalButtons = explorer
    ? [...explorer.querySelectorAll<HTMLButtonElement>("button[data-agent-goal]")]
    : [];
  const searchInput = explorer?.querySelector<HTMLInputElement>("input[data-agents-search]") ?? null;
  const cards = explorer
    ? [...explorer.querySelectorAll<HTMLElement>("[data-group='project'] [data-agent]")]
    : [];
  const counter = explorer?.querySelector<HTMLElement>("[data-agents-count]") ?? null;
  const emptyState = explorer?.querySelector<HTMLElement>("[data-agents-empty]") ?? null;
  const resetButtons = [...root.querySelectorAll<HTMLButtonElement>("button[data-agents-reset]")];
  const motionToggle = explorer?.querySelector<HTMLButtonElement>("button[data-agents-motion-toggle]") ?? null;
  const copyStatus = root.querySelector<HTMLElement>("[data-agents-copy-status]");
  const copyButtons = [...root.querySelectorAll<HTMLButtonElement>("button[data-copy]")];
  const comboJumpButtons = [...root.querySelectorAll<HTMLButtonElement>("button[data-combo-jump]")];

  marker.dataset.agentsPageReady = "true";

  const mm: (query: string) => MotionQueryLike =
    deps.matchMedia ??
    (typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? (q: string) => window.matchMedia(q)
      : () => ({ matches: false }));
  const motionQuery = mm("(prefers-reduced-motion: reduce)");
  let reduceMotion = motionQuery.matches;
  let motionPaused = false;
  let pendingPromote = false;
  let activeTrack = "all";
  let activeGoal: string | null = null;
  let activeQuery = "";

  const cleanups: Array<() => void> = [];
  const timers: number[] = [];
  const copyTimers = new Map<HTMLButtonElement, number>();
  let disposed = false;

  const schedule = (fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timers.push(id);
    return id;
  };

  const syncMotionToggleUi = () => {
    if (!motionToggle) return;
    motionToggle.hidden = reduceMotion;
    motionToggle.setAttribute("aria-pressed", motionPaused ? "true" : "false");
  };

  const broadcastPause = (paused: boolean) => {
    if (!explorer) return;
    for (const npc of explorer.querySelectorAll<HTMLElement>("[data-character-npc]")) {
      npc.dispatchEvent(new CustomEvent("npc-stage:set-paused", { detail: { paused } }));
    }
  };

  const promoteFirstTwoVisible = () => {
    if (reduceMotion || motionPaused) return;
    let promoted = 0;
    for (const card of cards) {
      if (card.hidden) continue;
      const npc = card.querySelector<HTMLElement>("[data-character-npc]");
      if (!npc) continue;
      npc.dispatchEvent(new CustomEvent("npc-stage:promote"));
      promoted += 1;
      if (promoted >= 2) break;
    }
  };

  const applyFilters = (promoteVisible: boolean) => {
    const q = activeQuery.trim().toLowerCase();
    for (const btn of trackButtons) {
      btn.setAttribute("aria-pressed", btn.dataset.agentsTrack === activeTrack ? "true" : "false");
    }
    for (const btn of goalButtons) {
      btn.setAttribute("aria-pressed", btn.dataset.agentGoal === activeGoal ? "true" : "false");
    }

    let visible = 0;
    for (const card of cards) {
      const trackMatch = activeTrack === "all" || card.dataset.agentTrack === activeTrack;
      const goalList = (card.dataset.agentGoals ?? "").split(",").filter(Boolean);
      const goalMatch = !activeGoal || goalList.includes(activeGoal);
      const hay = (card.dataset.searchText ?? "").toLowerCase();
      const searchMatch = !q || hay.includes(q);
      const show = trackMatch && goalMatch && searchMatch;
      card.hidden = !show;
      if (show) visible += 1;
    }

    const isFiltered = activeTrack !== "all" || activeGoal !== null || q.length > 0;
    if (counter) {
      counter.textContent = countLabel(visible, cards.length, isFiltered);
    }
    if (emptyState) {
      emptyState.hidden = visible > 0 || cards.length === 0;
    }
    if (promoteVisible) {
      if (motionPaused && !reduceMotion) {
        pendingPromote = true;
      } else {
        pendingPromote = false;
        promoteFirstTwoVisible();
      }
    }
  };

  const resetFilters = (promoteVisible = true) => {
    activeTrack = "all";
    activeGoal = null;
    activeQuery = "";
    if (searchInput) searchInput.value = "";
    applyFilters(promoteVisible);
  };

  for (const btn of trackButtons) {
    const handler = () => {
      activeTrack = normalizeTrack(btn.dataset.agentsTrack);
      activeGoal = null;
      applyFilters(true);
    };
    btn.addEventListener("click", handler);
    cleanups.push(() => btn.removeEventListener("click", handler));
  }

  for (const btn of goalButtons) {
    const handler = () => {
      const target = normalizeGoal(btn.dataset.agentGoal);
      if (activeGoal === target) {
        activeGoal = null;
      } else {
        activeGoal = target;
        activeTrack = "all";
      }
      applyFilters(true);
    };
    btn.addEventListener("click", handler);
    cleanups.push(() => btn.removeEventListener("click", handler));
  }

  if (searchInput) {
    const handler = () => {
      activeQuery = searchInput.value;
      applyFilters(false);
    };
    searchInput.addEventListener("input", handler);
    cleanups.push(() => searchInput.removeEventListener("input", handler));
  }

  for (const btn of resetButtons) {
    const handler = () => resetFilters(true);
    btn.addEventListener("click", handler);
    cleanups.push(() => btn.removeEventListener("click", handler));
  }

  const handleMotionToggle = () => {
    if (reduceMotion) return;
    motionPaused = !motionPaused;
    syncMotionToggleUi();
    broadcastPause(motionPaused);
    if (!motionPaused && pendingPromote) {
      pendingPromote = false;
      promoteFirstTwoVisible();
    }
  };
  motionToggle?.addEventListener("click", handleMotionToggle);
  cleanups.push(() => motionToggle?.removeEventListener("click", handleMotionToggle));

  const handleMotionChange = (event: { matches: boolean }) => {
    reduceMotion = event.matches;
    if (reduceMotion) pendingPromote = false;
    syncMotionToggleUi();
  };
  motionQuery.addEventListener?.("change", handleMotionChange);
  cleanups.push(() => motionQuery.removeEventListener?.("change", handleMotionChange));

  // Per-card setup tabs (Colympus App / Live MCP or Open Source CLI)
  for (const tabGroup of root.querySelectorAll<HTMLElement>("[data-agent-tabs]")) {
    const card = tabGroup.closest<HTMLElement>("[data-agent]") ?? tabGroup.parentElement;
    if (!card) continue;
    const buttons = [...tabGroup.querySelectorAll<HTMLButtonElement>("button[data-agent-tab]")];
    const panels = [...card.querySelectorAll<HTMLElement>("[data-agent-tab-panel]")];
    for (const btn of buttons) {
      const handler = () => {
        const selected = btn.dataset.agentTab;
        for (const other of buttons) {
          other.setAttribute("aria-pressed", other === btn ? "true" : "false");
        }
        for (const panel of panels) {
          panel.hidden = panel.dataset.agentTabPanel !== selected;
        }
      };
      btn.addEventListener("click", handler);
      cleanups.push(() => btn.removeEventListener("click", handler));
    }
  }

  // Progressive-enhancement copy buttons
  const resolvedClipboard =
    deps.clipboard ?? (typeof navigator !== "undefined" ? navigator.clipboard : undefined);
  for (const btn of copyButtons) {
    const targetId = btn.dataset.copy ?? "";
    const targetEl = targetId ? findElementById(root, targetId) : null;
    if (!targetEl) continue;
    btn.dataset.ready = "true";
    const originalLabel = btn.textContent?.trim() ?? "Copy";
    const nounLabel = originalLabel.replace(/^copy\s+/i, "").trim().toLowerCase() || "snippet";
    const isHiddenSource = Boolean(targetEl.closest(".visually-hidden"));
    const handler = async () => {
      const text = targetEl.textContent ?? "";
      let ok = await copyText(text, resolvedClipboard);
      if (disposed) return;
      if (!ok && targetEl.ownerDocument) {
        ok = selectAndCopy(targetEl.ownerDocument, targetEl);
      }
      const prevTimer = copyTimers.get(btn);
      if (prevTimer !== undefined) window.clearTimeout(prevTimer);
      if (ok) {
        btn.textContent = "Copied!";
        if (copyStatus) copyStatus.textContent = `Copied ${nounLabel} to clipboard.`;
        copyTimers.set(
          btn,
          schedule(() => {
            copyTimers.delete(btn);
            if (!disposed) btn.textContent = originalLabel;
          }, 1800),
        );
      } else if (copyStatus) {
        btn.textContent = originalLabel;
        copyStatus.textContent = isHiddenSource
          ? "Copy was blocked. Copy the visible endpoint URL or open /connect/ for setup steps."
          : "Copy was blocked. The snippet is selected; press Ctrl+C or Cmd+C.";
      }
    };
    btn.addEventListener("click", handler);
    cleanups.push(() => {
      btn.removeEventListener("click", handler);
      delete btn.dataset.ready;
      btn.textContent = originalLabel;
    });
  }

  // Interactive Team Combo jump pills
  for (const btn of comboJumpButtons) {
    const handler = () => {
      const slug = btn.dataset.comboJump ?? "";
      if (!slug) return;
      const targetCard = findElementById(root, slug);
      if (!targetCard) return;
      if (targetCard.hidden) {
        resetFilters(false);
      }
      if (typeof targetCard.scrollIntoView === "function") {
        targetCard.scrollIntoView({
          behavior: reduceMotion ? "auto" : "smooth",
          block: "center",
        });
      }
      const npc = targetCard.querySelector<HTMLElement>("[data-character-npc]");
      if (npc && !reduceMotion && !motionPaused) {
        npc.dispatchEvent(new CustomEvent("npc-stage:promote"));
      }
      targetCard.dataset.agentHighlight = "true";
      schedule(() => {
        delete targetCard.dataset.agentHighlight;
      }, 1800);
      const focusTarget =
        targetCard.querySelector<HTMLElement>("[data-npc-open]") ??
        targetCard.querySelector<HTMLElement>("h3") ??
        targetCard;
      focusTarget.focus?.({ preventScroll: true });
    };
    btn.addEventListener("click", handler);
    cleanups.push(() => btn.removeEventListener("click", handler));
  }

  // Hydrate initial filter state from URL query params (without touching #hash).
  let hasUrlFilter = false;
  const search = deps.search ?? (typeof window !== "undefined" ? window.location.search : "");
  if (search) {
    const params = new URLSearchParams(search);
    const paramGoal = normalizeGoal(params.get("goal"));
    const paramTrack = normalizeTrack(params.get("track"));
    const paramQuery = params.get("q") ?? "";
    if (paramGoal) {
      activeGoal = paramGoal;
      activeTrack = "all";
      hasUrlFilter = true;
    } else if (paramTrack !== "all") {
      activeTrack = paramTrack;
      hasUrlFilter = true;
    }
    if (paramQuery) {
      activeQuery = paramQuery;
      if (searchInput) searchInput.value = paramQuery;
      hasUrlFilter = true;
    }
  }

  syncMotionToggleUi();
  applyFilters(hasUrlFilter);
  const mcpGate = createAgentsMcpAuthGate(root, { isDisposed: () => disposed });

  return () => {
    disposed = true;
    mcpGate.dispose();
    for (const id of timers) window.clearTimeout(id);
    copyTimers.clear();
    for (const fn of cleanups) fn();
    delete marker.dataset.agentsPageReady;
  };
}

export interface AgentsMcpAuthGateDeps {
  cookie?: string;
  fetchFn?: typeof fetch;
  fetchSessionMeFn?: () => Promise<{ ok: boolean; status: number; member: { email_verified?: boolean } | null }>;
  clearCookieFn?: () => void;
  win?: EventTarget | null;
  isDisposed?: () => boolean;
}

export async function initAgentsMcpAuthGate(
  root: ParentNode = document,
  deps: AgentsMcpAuthGateDeps = {},
): Promise<"guest" | "unverified" | "verified"> {
  const result = createAgentsMcpAuthGate(root, deps);
  return result.ready;
}

function createAgentsMcpAuthGate(
  root: ParentNode = document,
  deps: AgentsMcpAuthGateDeps = {},
): { ready: Promise<"guest" | "unverified" | "verified">; dispose: () => void } {
  const guestGates = [...root.querySelectorAll<HTMLElement>("[data-agents-mcp-guest-gate]")];
  const unverifiedGates = [...root.querySelectorAll<HTMLElement>("[data-agents-mcp-unverified-gate]")];
  const unlockedBlocks = [...root.querySelectorAll<HTMLElement>("[data-agents-mcp-unlocked]")];

  let localDisposed = false;
  const isGone = () => localDisposed || Boolean(deps.isDisposed?.());

  const applyView = (state: "guest" | "unverified" | "verified") => {
    if (isGone()) return;
    for (const el of guestGates) el.hidden = state !== "guest";
    for (const el of unverifiedGates) el.hidden = state !== "unverified";
    for (const el of unlockedBlocks) el.hidden = state !== "verified";
  };

  if (guestGates.length === 0 && unverifiedGates.length === 0 && unlockedBlocks.length === 0) {
    return { ready: Promise.resolve("guest"), dispose: () => undefined };
  }

  const evaluate = async (): Promise<"guest" | "unverified" | "verified"> => {
    const cookie = deps.cookie ?? (typeof document !== "undefined" ? document.cookie : "");
    if (!hasLoggedInCookie(cookie)) {
      applyView("guest");
      return "guest";
    }
    try {
      const res = deps.fetchSessionMeFn
        ? await deps.fetchSessionMeFn()
        : deps.fetchFn
          ? await deps.fetchFn("/api/auth/me", {
              credentials: "same-origin",
              headers: { Accept: "application/json" },
            }).then(async (raw) => {
              if (!raw.ok) return { ok: false, status: raw.status, member: null };
              const data = (await raw.json()) as { member?: { email_verified?: boolean } };
              return { ok: true, status: raw.status, member: data.member ?? null };
            })
          : await fetchSessionMe();
      if (isGone()) return "guest";
      if (res.status === 401) {
        (deps.clearCookieFn ?? clearLoggedInCookie)();
        applyView("guest");
        return "guest";
      }
      if (!res.ok || !res.member) {
        applyView("guest");
        return "guest";
      }
      const nextState = res.member.email_verified === true ? "verified" : "unverified";
      applyView(nextState);
      return nextState;
    } catch {
      applyView("guest");
      return "guest";
    }
  };

  const target = deps.win === undefined ? (typeof window !== "undefined" ? window : null) : deps.win;
  const onAuthState = (event: Event) => {
    const detail = (event as CustomEvent<{ loggedIn?: boolean }>).detail;
    if (detail?.loggedIn === false) {
      applyView("guest");
      return;
    }
    void evaluate();
  };
  target?.addEventListener("cs:auth-state", onAuthState);

  return {
    ready: evaluate(),
    dispose: () => {
      localDisposed = true;
      target?.removeEventListener("cs:auth-state", onAuthState);
    },
  };
}
