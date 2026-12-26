// Accessible WAI-ARIA tablist controller for the 9-tab /account/ portal.
// Implements roving tabindex, ArrowLeft/ArrowRight wrapping, Home/End,
// Enter/Space activation, selection-follows-focus, and URL hash sync.

import { SAFE_RETURN_PATH_PREFIXES, sanitizeReturnPath } from "../../lib/auth/return-path";

export { SAFE_RETURN_PATH_PREFIXES, sanitizeReturnPath };

export const ACCOUNT_TAB_IDS = [
  "settings",
  "security",
  "ai-apps",
  "preferences",
  "quests",
  "profile",
  "karma",
  "privacy",
  "claims",
] as const;

export type AccountTabId = (typeof ACCOUNT_TAB_IDS)[number];
const ACCOUNT_TAB_SET: ReadonlySet<string> = new Set(ACCOUNT_TAB_IDS);

export const CLAIM_DIRECTORY_IDS = [
  "startuper",
  "startup",
  "investor",
  "mentor",
  "sponsor",
  "economic-development",
] as const;

export type ClaimDirectoryId = (typeof CLAIM_DIRECTORY_IDS)[number];
const CLAIM_DIRECTORY_SET: ReadonlySet<string> = new Set(CLAIM_DIRECTORY_IDS);

export const CLAIM_ENTITY_KINDS = ["organization", "individual"] as const;
export type ClaimEntityKind = (typeof CLAIM_ENTITY_KINDS)[number];
const CLAIM_ENTITY_KIND_SET: ReadonlySet<string> = new Set(CLAIM_ENTITY_KINDS);

// Matches SlugSchema in packages/shared/src/resource.ts without importing zod.
const CLAIM_TARGET_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function sanitizeAccountTab(raw: string | null | undefined): AccountTabId | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^#/, "");
  return ACCOUNT_TAB_SET.has(cleaned) ? (cleaned as AccountTabId) : null;
}

export function sanitizeClaimDirectory(raw: string | null | undefined): ClaimDirectoryId | null {
  if (!raw) return null;
  const cleaned = raw.trim();
  return CLAIM_DIRECTORY_SET.has(cleaned) ? (cleaned as ClaimDirectoryId) : null;
}

export function sanitizeClaimEntityKind(raw: string | null | undefined): ClaimEntityKind | null {
  if (!raw) return null;
  const cleaned = raw.trim();
  return CLAIM_ENTITY_KIND_SET.has(cleaned) ? (cleaned as ClaimEntityKind) : null;
}

export function sanitizeClaimTarget(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim();
  if (cleaned.length === 0 || cleaned.length > 80) return null;
  return CLAIM_TARGET_RE.test(cleaned) ? cleaned : null;
}

export interface SanitizedAccountDestination {
  tab: AccountTabId | null;
  claim: ClaimDirectoryId | null;
  target: string | null;
  entity_kind?: ClaimEntityKind | null;
}

export function sanitizeAccountDestination(input: {
  tab?: string | null;
  claim?: string | null;
  target?: string | null;
  entity_kind?: string | null;
}): SanitizedAccountDestination {
  const claim = sanitizeClaimDirectory(input.claim);
  const target = claim && claim !== "startuper" ? sanitizeClaimTarget(input.target) : null;
  const entity_kind = claim ? sanitizeClaimEntityKind(input.entity_kind) : null;
  const tab = sanitizeAccountTab(input.tab) ?? (claim ? "claims" : null);
  return { tab, claim, target, entity_kind };
}

export function buildAccountUrl(
  dest: SanitizedAccountDestination,
  extraParams: Record<string, string | null | undefined> = {},
  origin = "",
): string {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries(extraParams)) {
    if (v) next.set(k, v);
  }
  if (dest.claim) {
    next.set("claim", dest.claim);
    if (dest.target) next.set("target", dest.target);
    if (dest.entity_kind) next.set("entity_kind", dest.entity_kind);
  }
  const qs = next.toString();
  const hash = dest.tab ? `#${dest.tab}` : "";
  return `${origin}/account/${qs ? `?${qs}` : ""}${hash}`;
}

export function accountDestinationForTab(raw: string | null | undefined): string {
  const tab = sanitizeAccountTab(raw);
  return tab ? `/account/#${tab}` : "/account/";
}

export function accountDestinationFromParams(params: URLSearchParams): string {
  const safeNext = sanitizeReturnPath(params.get("next"));
  if (safeNext) return safeNext;
  return buildAccountUrl(
    sanitizeAccountDestination({
      tab: params.get("tab"),
      claim: params.get("claim"),
      target: params.get("target"),
      entity_kind: params.get("entity_kind"),
    }),
  );
}

export function loginHrefFromAccountLocation(
  search: string,
  hash: string,
  extra?: Record<string, string>,
): string {
  const src = new URLSearchParams(search);
  const claim = sanitizeClaimDirectory(src.get("claim"));
  const target = claim && claim !== "startuper" ? sanitizeClaimTarget(src.get("target")) : null;
  const entityKind = claim ? sanitizeClaimEntityKind(src.get("entity_kind")) : null;
  const tab = sanitizeAccountTab(hash) ?? (claim ? "claims" : null);
  const next = new URLSearchParams();
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      if (v) next.set(k, v);
    }
  }
  if (tab) next.set("tab", tab);
  if (claim) {
    next.set("claim", claim);
    if (target) next.set("target", target);
    if (entityKind) next.set("entity_kind", entityKind);
  }
  const qs = next.toString();
  return qs ? `/login/?${qs}` : "/login/";
}

export interface AccountTabsController {
  selectTab(id: string, opts?: { focus?: boolean; updateHash?: boolean }): boolean;
  getSelectedId(): string | null;
  destroy(): void;
}

function getTabButtons(tablist: Element): HTMLButtonElement[] {
  const buttons: HTMLButtonElement[] = [];
  for (const node of tablist.querySelectorAll('[role="tab"]')) {
    if (node instanceof HTMLButtonElement) buttons.push(node);
  }
  return buttons;
}

function getTabPanels(root: Element): HTMLElement[] {
  const panels: HTMLElement[] = [];
  for (const node of root.querySelectorAll('[role="tabpanel"]')) {
    if (node instanceof HTMLElement) panels.push(node);
  }
  return panels;
}

export interface AccountTabsOptions {
  onChange?: (id: string, prevId: string | null) => void;
}

export function initAccountTabs(
  root: Element,
  options: AccountTabsOptions = {},
): AccountTabsController | null {
  const tablist = root.querySelector('[role="tablist"]');
  if (!tablist) return null;

  const tabs = getTabButtons(tablist);
  const panels = getTabPanels(root);
  if (tabs.length === 0) return null;

  const validIds = new Set(
    tabs.map((tab) => tab.dataset.tab ?? "").filter((id) => id.length > 0),
  );

  let selectedId: string | null =
    tabs.find((t) => t.getAttribute("aria-selected") === "true")?.dataset.tab ??
    tabs[0]?.dataset.tab ??
    null;

  const applySelection = (
    id: string,
    opts: { focus?: boolean; updateHash?: boolean } = {},
  ): boolean => {
    if (!validIds.has(id)) return false;
    const prevId = selectedId;
    selectedId = id;

    let activeTab: HTMLButtonElement | null = null;
    for (const tab of tabs) {
      const isSelected = tab.dataset.tab === id;
      tab.setAttribute("aria-selected", isSelected ? "true" : "false");
      tab.setAttribute("tabindex", isSelected ? "0" : "-1");
      if (isSelected) activeTab = tab;
    }

    for (const panel of panels) {
      const isMatch = panel.dataset.panel === id;
      panel.hidden = !isMatch;
      if (isMatch) panel.setAttribute("tabindex", "0");
      else panel.removeAttribute("tabindex");
    }

    if (activeTab) {
      if (opts.focus) activeTab.focus();
      if (typeof activeTab.scrollIntoView === "function") {
        try {
          activeTab.scrollIntoView({ block: "nearest", inline: "nearest" });
        } catch {
          activeTab.scrollIntoView();
        }
      }
    }

    if (opts.updateHash && typeof window !== "undefined") {
      try {
        window.history.replaceState(null, "", `#${id}`);
      } catch {
        // Ignore history restrictions in sandboxed contexts.
      }
    }

    if (prevId !== id && options.onChange) {
      options.onChange(id, prevId);
    }

    return true;
  };

  const initialHash =
    typeof window !== "undefined" ? window.location.hash.replace(/^#/, "") : "";
  if (initialHash && validIds.has(initialHash)) {
    applySelection(initialHash, { focus: false, updateHash: false });
  } else if (selectedId) {
    applySelection(selectedId, { focus: false, updateHash: false });
  }

  const onTabClick = (event: Event) => {
    const target = event.currentTarget;
    if (!(target instanceof HTMLButtonElement)) return;
    const id = target.dataset.tab;
    if (id) applySelection(id, { focus: false, updateHash: true });
  };

  const onTabKeydown = (event: KeyboardEvent) => {
    const target = event.currentTarget;
    if (!(target instanceof HTMLButtonElement)) return;
    const index = tabs.indexOf(target);
    if (index < 0) return;

    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % tabs.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = tabs.length - 1;
    } else if (event.key === "Enter" || event.key === " ") {
      const id = target.dataset.tab;
      if (id) {
        event.preventDefault();
        applySelection(id, { focus: false, updateHash: true });
      }
      return;
    }

    if (nextIndex === null) return;
    const nextTab = tabs[nextIndex];
    const nextId = nextTab?.dataset.tab;
    if (!nextId) return;
    event.preventDefault();
    applySelection(nextId, { focus: true, updateHash: true });
  };

  const onHashChange = () => {
    const hashId = window.location.hash.replace(/^#/, "");
    if (hashId && validIds.has(hashId) && hashId !== selectedId) {
      applySelection(hashId, { focus: false, updateHash: false });
    }
  };

  for (const tab of tabs) {
    tab.addEventListener("click", onTabClick);
    tab.addEventListener("keydown", onTabKeydown);
  }
  if (typeof window !== "undefined") {
    window.addEventListener("hashchange", onHashChange);
  }

  return {
    selectTab: applySelection,
    getSelectedId: () => selectedId,
    destroy: () => {
      for (const tab of tabs) {
        tab.removeEventListener("click", onTabClick);
        tab.removeEventListener("keydown", onTabKeydown);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("hashchange", onHashChange);
      }
    },
  };
}
