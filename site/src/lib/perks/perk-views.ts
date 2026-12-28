// Shared split between Startup Perks (tools, design, finance/legal partner
// deals) and Cloud & AI Credit Programs (cloud/GPU and AI inference credits).
// Pure TypeScript with zero runtime dependencies so Astro pages, unit tests,
// and home-data can import it directly.

export type PerkView = "all" | "perks" | "programs";

export const PERK_VIEW_CATEGORIES = {
  perks: ["dev-tools", "design-productivity", "finance-legal"],
  programs: ["cloud-gpu", "ai-inference"],
} as const;

const PERK_CATEGORY_SET: ReadonlySet<string> = new Set(PERK_VIEW_CATEGORIES.perks);

export function perkViewForCategory(category: string): Exclude<PerkView, "all"> {
  return PERK_CATEGORY_SET.has(category) ? "perks" : "programs";
}

export function parsePerkView(raw: string | null | undefined): PerkView {
  if (raw === "perks" || raw === "programs") return raw;
  return "all";
}

export const PERKS_PATH = "/perks/";
export const CREDITS_PATH = "/startup-credits/";

export function catalogPathForCategory(category: string): typeof PERKS_PATH | typeof CREDITS_PATH {
  return perkViewForCategory(category) === "perks" ? PERKS_PATH : CREDITS_PATH;
}

export function perkCatalogUrl(perk: { id: string; category: string }): string {
  return `${catalogPathForCategory(perk.category)}#p-${perk.id}`;
}

export function resolvePerksRedirect(
  search: string,
  hash: string,
  creditIds: ReadonlySet<string>,
): { redirectTo: string | null; cleanSearch: string | null } {
  const params = new URLSearchParams(search);
  const hashId = hash.startsWith("#p-") ? hash.slice(3) : "";
  if (params.get("view") === "programs" || hash === "#individual-offers" || (hashId !== "" && creditIds.has(hashId))) {
    params.delete("view");
    const qs = params.toString();
    return { redirectTo: `${CREDITS_PATH}${qs ? `?${qs}` : ""}${hash}`, cleanSearch: null };
  }
  const view = params.get("view");
  if (view === "perks" || view === "all") {
    params.delete("view");
    const qs = params.toString();
    return { redirectTo: null, cleanSearch: qs ? `?${qs}` : "" };
  }
  return { redirectTo: null, cleanSearch: null };
}

export function partitionPerks<T extends { category: string }>(rows: readonly T[]): { perks: T[]; programs: T[] } {
  const perks: T[] = [];
  const programs: T[] = [];
  for (const row of rows) {
    if (perkViewForCategory(row.category) === "perks") {
      perks.push(row);
    } else {
      programs.push(row);
    }
  }
  return { perks, programs };
}

export function formatCapPlus(totalUsd: number): string {
  if (totalUsd >= 1_000_000) {
    const tenths = Math.floor(totalUsd / 100_000) / 10;
    return `$${tenths.toFixed(1)}M+`;
  }
  if (totalUsd >= 10_000) {
    const tens = Math.floor(totalUsd / 10_000) * 10;
    return `$${tens}K+`;
  }
  return `$${totalUsd.toLocaleString("en-US")}`;
}

export interface PerkViewRow {
  category: string;
  credit_max: number | null;
}

export interface PerkViewSummary {
  total: number;
  perksCount: number;
  perksCap: number;
  perksCapLabel: string;
  programsCount: number;
  programsCap: number;
  programsCapLabel: string;
}

export function summarizePerkViews(rows: readonly PerkViewRow[]): PerkViewSummary {
  let perksCount = 0;
  let perksCap = 0;
  let programsCount = 0;
  let programsCap = 0;
  for (const row of rows) {
    const cap = row.credit_max ?? 0;
    if (perkViewForCategory(row.category) === "perks") {
      perksCount += 1;
      perksCap += cap;
    } else {
      programsCount += 1;
      programsCap += cap;
    }
  }
  return {
    total: rows.length,
    perksCount,
    perksCap,
    perksCapLabel: formatCapPlus(perksCap),
    programsCount,
    programsCap,
    programsCapLabel: formatCapPlus(programsCap),
  };
}
