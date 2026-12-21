// Progressive enhancement: hydrates live World Impact Karma tier pills and
// optional Bayesian-score sorting (N >= 5 verified ratings) from D1 across
// Startups, Investors, Sponsors, and Mentors directory cards/rows.

export const MIN_KARMA_SORT_RATINGS = 5;

export interface RatingAggregateEntry {
  target_id: string;
  ratings_count?: number;
  bayesian_score?: number;
  tier?: { id: string; label: string };
}

interface RatingsPayload {
  entries?: RatingAggregateEntry[];
  gated_target_ids?: string[];
}

export interface SortableKarmaItem {
  readonly element: HTMLElement;
  readonly alphaIndex: number;
  readonly targetId: string;
  bayesianScore?: number;
  ratingsCount?: number;
}

export function isQualifiedKarmaEntry(
  entry: RatingAggregateEntry,
  minRatings = MIN_KARMA_SORT_RATINGS,
): entry is RatingAggregateEntry & { bayesian_score: number; ratings_count: number } {
  return (
    typeof entry.bayesian_score === "number" &&
    Number.isFinite(entry.bayesian_score) &&
    typeof entry.ratings_count === "number" &&
    Number.isFinite(entry.ratings_count) &&
    entry.ratings_count >= minRatings
  );
}

/**
 * Places qualified entries (N >= 5 verified ratings) before unqualified entries.
 * Qualified entries sort by bayesian_score desc, ratings_count desc, then
 * original alphabetical index asc. Unqualified entries preserve alpha order.
 */
export function compareKarmaItems(
  a: Pick<SortableKarmaItem, "alphaIndex" | "bayesianScore" | "ratingsCount">,
  b: Pick<SortableKarmaItem, "alphaIndex" | "bayesianScore" | "ratingsCount">,
): number {
  const aQual = typeof a.bayesianScore === "number" && Number.isFinite(a.bayesianScore);
  const bQual = typeof b.bayesianScore === "number" && Number.isFinite(b.bayesianScore);
  if (aQual && !bQual) return -1;
  if (!aQual && bQual) return 1;
  if (aQual && bQual) {
    const scoreDiff = b.bayesianScore! - a.bayesianScore!;
    if (scoreDiff !== 0) return scoreDiff;
    const countDiff = (b.ratingsCount ?? 0) - (a.ratingsCount ?? 0);
    if (countDiff !== 0) return countDiff;
  }
  return a.alphaIndex - b.alphaIndex;
}

export interface HydrateBoardRatingsOptions {
  endpoint: string;
  slotAttr: string;
  tierDatasetKey: string;
  sortContainerSelector?: string;
  sortItemSelector?: string;
  sortControlsSelector?: string;
  minSortRatings?: number;
}

function slotDatasetKey(slotAttr: string): string {
  return slotAttr.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

export function hydrateBoardRatings(options: HydrateBoardRatingsOptions): Promise<void> {
  const {
    endpoint,
    slotAttr,
    tierDatasetKey,
    sortContainerSelector,
    sortItemSelector,
    sortControlsSelector,
    minSortRatings = MIN_KARMA_SORT_RATINGS,
  } = options;

  return (async () => {
    try {
      const res = await fetch(endpoint);
      if (!res.ok) return;
      const data = (await res.json()) as RatingsPayload;
      const dsKey = slotDatasetKey(slotAttr);
      const slots = new Map<string, HTMLElement>();
      for (const slot of document.querySelectorAll<HTMLElement>(`[data-${slotAttr}]`)) {
        const id = slot.dataset[dsKey];
        if (id) slots.set(id, slot);
      }

      const gatedIds = new Set(data.gated_target_ids ?? []);
      const qualifiedByTarget = new Map<string, { bayesianScore: number; ratingsCount: number }>();

      for (const entry of data.entries ?? []) {
        if (gatedIds.has(entry.target_id)) continue;
        const qualified = isQualifiedKarmaEntry(entry, minSortRatings);
        if (qualified) {
          qualifiedByTarget.set(entry.target_id, {
            bayesianScore: entry.bayesian_score,
            ratingsCount: entry.ratings_count,
          });
        }
        const slot = slots.get(entry.target_id);
        if (!slot || (!entry.tier && !qualified)) continue;
        const p = document.createElement("p");
        p.className = "pills";
        if (entry.tier) {
          const span = document.createElement("span");
          span.dataset[tierDatasetKey] = entry.tier.id;
          span.textContent = entry.tier.label;
          p.appendChild(span);
        }
        if (qualified) {
          const scoreSpan = document.createElement("span");
          scoreSpan.dataset.karmaScore = entry.bayesian_score.toFixed(3);
          scoreSpan.textContent = `${entry.bayesian_score.toFixed(2)} (N=${entry.ratings_count})`;
          p.appendChild(scoreSpan);
        }
        slot.replaceChildren(p);
      }

      for (const id of data.gated_target_ids ?? []) {
        const slot = slots.get(id);
        if (!slot) continue;
        const p = document.createElement("p");
        p.className = "meta";
        const link = document.createElement("a");
        link.href = "https://guild.coloradostartups.org/";
        link.textContent = "verified members";
        p.appendChild(document.createTextNode("Community feedback gated to "));
        p.appendChild(link);
        p.appendChild(document.createTextNode("."));
        slot.replaceChildren(p);
      }

      if (!sortContainerSelector || !sortItemSelector) return;
      const container = document.querySelector<HTMLElement>(sortContainerSelector);
      if (!container) return;

      const items: SortableKarmaItem[] = [...container.querySelectorAll<HTMLElement>(sortItemSelector)].map(
        (element, alphaIndex) => {
          const slot = element.querySelector<HTMLElement>(`[data-${slotAttr}]`);
          const targetId = slot?.dataset[dsKey] ?? "";
          const q = targetId ? qualifiedByTarget.get(targetId) : undefined;
          if (q) {
            element.dataset.karmaScore = q.bayesianScore.toFixed(3);
            element.dataset.karmaCount = String(q.ratingsCount);
          }
          return {
            element,
            alphaIndex,
            targetId,
            bayesianScore: q?.bayesianScore,
            ratingsCount: q?.ratingsCount,
          };
        },
      );

      const qualifiedCount = items.filter((item) => typeof item.bayesianScore === "number").length;
      if (qualifiedCount === 0) return;

      const controlsRoot = sortControlsSelector ? document.querySelector(sortControlsSelector) : document;
      const alphaBtn = controlsRoot?.querySelector<HTMLButtonElement>('[data-sort-mode="alpha"]') ?? null;
      const karmaBtn = controlsRoot?.querySelector<HTMLButtonElement>('[data-sort-mode="karma"]') ?? null;
      const statusEl = controlsRoot?.querySelector<HTMLElement>("[data-karma-sort-status]") ?? null;

      if (karmaBtn) karmaBtn.disabled = false;

      const applySort = (mode: "alpha" | "karma") => {
        const ordered =
          mode === "karma"
            ? [...items].sort(compareKarmaItems)
            : [...items].sort((a, b) => a.alphaIndex - b.alphaIndex);
        for (const item of ordered) container.appendChild(item.element);

        if (alphaBtn) {
          const active = mode === "alpha";
          alphaBtn.classList.toggle("filter-pill--on", active);
          alphaBtn.setAttribute("aria-pressed", active ? "true" : "false");
        }
        if (karmaBtn) {
          const active = mode === "karma";
          karmaBtn.classList.toggle("filter-pill--on", active);
          karmaBtn.setAttribute("aria-pressed", active ? "true" : "false");
        }
        if (statusEl) {
          statusEl.textContent =
            mode === "karma"
              ? `Sorted by World Impact Karma (${qualifiedCount} ${qualifiedCount === 1 ? "entry" : "entries"} with ${minSortRatings}+ verified ratings). Verified editions lock in April.`
              : `Sorted A to Z (${qualifiedCount} ${qualifiedCount === 1 ? "entry" : "entries"} ready for World Impact Karma sorting). Verified editions lock in April.`;
        }
      };

      alphaBtn?.addEventListener("click", () => applySort("alpha"));
      karmaBtn?.addEventListener("click", () => applySort("karma"));

      const requestedSort = new URLSearchParams(window.location.search).get("sort");
      applySort(requestedSort === "alpha" ? "alpha" : "karma");
    } catch {
      // Progressive enhancement only; static snapshot stays intact offline.
    }
  })();
}
