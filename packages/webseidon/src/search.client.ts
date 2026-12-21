// Client-side cross-site Pagefind federation across all 8 Colorado Startups domains.
// Keeps local <pagefind-config>/<pagefind-input>/<pagefind-results> untouched for offline & e2e runs,
// and pre-probes remote origins before calling pagefind.mergeIndex so offline domains never wedge results.
import {
  buildSiteSearchUrl,
  ECOSYSTEM_SEARCH_SITES,
  identifySiteForUrl,
  otherSearchSites,
  parseExcerptSegments,
  resolveResultUrl,
  type EcosystemSearchSite,
} from "./search.ts";

interface PagefindData {
  url: string;
  meta?: { title?: string };
  excerpt?: string;
}

interface PagefindHit {
  id: string;
  data: () => Promise<PagefindData>;
}

interface PagefindApi {
  options?: (opts: Record<string, unknown>) => Promise<void>;
  mergeIndex: (indexPath: string, opts?: { baseUrl?: string }) => Promise<void>;
  search: (term: string) => Promise<{ results: PagefindHit[] }>;
}

const PROBE_TIMEOUT_MS = 4000;
const DEBOUNCE_MS = 220;
const MAX_FEDERATED_RESULTS = 18;

async function probeRemoteIndex(site: EcosystemSearchSite): Promise<boolean> {
  try {
    const res = await fetch(`${site.origin}/pagefind/pagefind-entry.json`, {
      mode: "cors",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    return res.ok;
  } catch {
    return false;
  }
}

let cachedMergePromise: Promise<{ api: PagefindApi | null; reachableCount: number }> | null = null;

async function loadFederatedPagefind(currentSiteId: string): Promise<{ api: PagefindApi | null; reachableCount: number }> {
  if (cachedMergePromise) return cachedMergePromise;
  cachedMergePromise = (async () => {
    const pfUrl = "/pagefind/pagefind.js";
    const api = (await import(/* @vite-ignore */ pfUrl)) as PagefindApi;
    if (typeof api.search !== "function" || typeof api.mergeIndex !== "function") {
      return { api: null, reachableCount: 0 };
    }
    const others = otherSearchSites(currentSiteId);
    const probes = await Promise.allSettled(others.map(async (site) => ({ site, ok: await probeRemoteIndex(site) })));
    let reachableCount = 1;
    for (const entry of probes) {
      if (entry.status !== "fulfilled" || !entry.value.ok) continue;
      const { site } = entry.value;
      try {
        await api.mergeIndex(`${site.origin}/pagefind/`, { baseUrl: site.origin });
        reachableCount += 1;
      } catch {
        // Ignore individual index merge failures so local + healthy sites keep serving results.
      }
    }
    return { api, reachableCount };
  })().catch(() => ({ api: null, reachableCount: 0 }));
  return cachedMergePromise;
}

function renderExcerpt(parent: HTMLElement, rawExcerpt: string): void {
  for (const seg of parseExcerptSegments(rawExcerpt)) {
    if (seg.highlighted) {
      const mark = document.createElement("mark");
      mark.textContent = seg.text;
      parent.append(mark);
    } else {
      parent.append(document.createTextNode(seg.text));
    }
  }
}

function readLocalInputValue(root: HTMLElement): string {
  const host = root.querySelector("pagefind-input");
  const input = host?.querySelector<HTMLInputElement>("input") ?? host?.shadowRoot?.querySelector<HTMLInputElement>("input");
  return input?.value.trim() ?? "";
}

function fillLocalInput(root: HTMLElement, query: string): void {
  void customElements.whenDefined("pagefind-input").then(() => {
    const tryFill = (tries: number) => {
      const host = root.querySelector("pagefind-input");
      const input = host?.querySelector<HTMLInputElement>("input") ?? host?.shadowRoot?.querySelector<HTMLInputElement>("input");
      if (input) {
        input.value = query;
        input.dispatchEvent(new Event("input", { bubbles: true }));
      } else if (tries > 0) {
        setTimeout(() => tryFill(tries - 1), 100);
      }
    };
    tryFill(30);
  });
}

export function initEcosystemSearch(root: HTMLElement | null = document.querySelector("[data-search]")): void {
  if (!root || root.dataset.searchBound === "true") return;
  root.dataset.searchBound = "true";

  const currentSiteId = root.dataset.currentSite || "main";
  const initialQ = new URLSearchParams(location.search).get("q")?.trim() ?? "";
  if (initialQ) fillLocalInput(root, initialQ);

  const scopeBtns = [...root.querySelectorAll<HTMLButtonElement>("[data-search-scope]")];
  const localBox = root.querySelector<HTMLElement>("[data-local-search]");
  const federatedBox = root.querySelector<HTMLElement>("[data-federated-search]");
  const federatedInput = root.querySelector<HTMLInputElement>("[data-federated-input]");
  const federatedStatus = root.querySelector<HTMLElement>("[data-federated-status]");
  const federatedList = root.querySelector<HTMLElement>("[data-federated-results]");
  const domainLinks = [...root.querySelectorAll<HTMLAnchorElement>("[data-domain-jump]")];

  const syncDomainLinks = (query: string) => {
    for (const anchor of domainLinks) {
      const origin = anchor.dataset.domainOrigin;
      if (origin) anchor.href = buildSiteSearchUrl(origin, query);
    }
  };
  syncDomainLinks(initialQ || federatedInput?.value.trim() || "");

  if (federatedInput && initialQ && !federatedInput.value) {
    federatedInput.value = initialQ;
  }

  let activeScope: "local" | "all" = "local";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;

  const runFederatedSearch = async (rawQuery: string) => {
    const query = rawQuery.trim();
    syncDomainLinks(query);
    if (!federatedStatus || !federatedList) return;
    if (!query) {
      federatedStatus.textContent = "Enter keywords to search across Colorado Startups and all 7 regional sites.";
      federatedList.replaceChildren();
      return;
    }

    const mySeq = ++seq;
    federatedStatus.textContent = `Connecting to ${ECOSYSTEM_SEARCH_SITES.length} live Pagefind indexes...`;
    const { api, reachableCount } = await loadFederatedPagefind(currentSiteId);
    if (mySeq !== seq) return;

    if (!api) {
      federatedStatus.textContent = "Search index is built for production previews; use the site links below to jump directly.";
      federatedList.replaceChildren();
      return;
    }

    let items: PagefindData[] = [];
    try {
      const searchRes = await api.search(query);
      if (mySeq !== seq) return;
      const hits = searchRes.results.slice(0, MAX_FEDERATED_RESULTS);
      const settled = await Promise.allSettled(hits.map((h) => h.data()));
      if (mySeq !== seq) return;
      items = settled
        .filter((r): r is PromiseFulfilledResult<PagefindData> => r.status === "fulfilled")
        .map((r) => r.value);
    } catch {
      if (mySeq !== seq) return;
      federatedStatus.textContent = "Federated search hit a network issue; use the site links below to search directly.";
      federatedList.replaceChildren();
      return;
    }

    const cards: HTMLElement[] = [];
    for (const item of items) {
      const resolvedUrl = resolveResultUrl(item.url || "", location.origin);
      if (!resolvedUrl) continue;
      const site = identifySiteForUrl(resolvedUrl, currentSiteId);

      const li = document.createElement("li");
      li.className = "fed-card";

      const badge = document.createElement("span");
      badge.className = "fed-badge";
      badge.style.setProperty("--site-accent", site.accent);
      badge.textContent = site.name;

      const titleLink = document.createElement("a");
      titleLink.className = "fed-title";
      titleLink.href = resolvedUrl;
      titleLink.textContent = item.meta?.title?.trim() || resolvedUrl;
      if (!resolvedUrl.startsWith(location.origin)) {
        titleLink.rel = "noopener";
      }

      const excerptEl = document.createElement("p");
      excerptEl.className = "fed-excerpt";
      if (item.excerpt) renderExcerpt(excerptEl, item.excerpt);

      li.append(badge, titleLink, excerptEl);
      cards.push(li);
    }

    federatedStatus.textContent = `${cards.length} result${cards.length === 1 ? "" : "s"} across ${reachableCount} of ${ECOSYSTEM_SEARCH_SITES.length} live sites.`;
    federatedList.replaceChildren(...cards);
  };

  for (const btn of scopeBtns) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.searchScope === "all" ? "all" : "local";
      if (next === activeScope) return;
      activeScope = next;
      for (const b of scopeBtns) {
        b.setAttribute("aria-pressed", String(b === btn));
      }
      if (localBox) localBox.hidden = next !== "local";
      if (federatedBox) federatedBox.hidden = next !== "all";
      if (next === "local") {
        syncDomainLinks(readLocalInputValue(root));
        return;
      }
      if (federatedInput) {
        if (!federatedInput.value.trim()) {
          const fromLocal = readLocalInputValue(root);
          if (fromLocal) federatedInput.value = fromLocal;
        }
        federatedInput.focus();
        void runFederatedSearch(federatedInput.value);
      }
    });
  }

  const syncFromLocal = () => {
    if (activeScope === "local") {
      syncDomainLinks(readLocalInputValue(root));
    }
  };
  localBox?.addEventListener("input", syncFromLocal);
  localBox?.addEventListener("change", syncFromLocal);
  // Pagefind's internal Clear button and Escape key reset input.value without firing input/change.
  localBox?.addEventListener("click", () => queueMicrotask(syncFromLocal));
  localBox?.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") queueMicrotask(syncFromLocal);
  });

  federatedInput?.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => void runFederatedSearch(federatedInput.value), DEBOUNCE_MS);
  });

  federatedInput?.form?.addEventListener("submit", (ev) => {
    ev.preventDefault();
    clearTimeout(timer);
    void runFederatedSearch(federatedInput.value);
  });
}
