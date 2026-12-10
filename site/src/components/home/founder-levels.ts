// Founder ascent tiers (Brand Decision 131, Colorado-Startups/website#163)
// and waitlist stage mapping. Kept runtime-agnostic so DOM tests and
// WaitlistForm share the exact same tier definitions without raw dollars.

export type TierId = "L0" | "L1" | "L2" | "L3" | "L4" | "L5";
export type ProgressionTrack = "revenue" | "capital";
export type WaitlistStageId = "idea" | "launch" | "growth";

export interface TierSpec {
  name: string;
  band: string;
  verify: string;
  waitlistStage: WaitlistStageId;
}

export const TIER_SPECS: Record<TierId, TierSpec> = {
  L0: { name: "Trailhead", band: "$0 to $10K", verify: "Self-reported", waitlistStage: "idea" },
  L1: { name: "Foothills", band: "$10K to $200K", verify: "Self-reported", waitlistStage: "launch" },
  L2: { name: "Basecamp", band: "$200K to $1M", verify: "Self-reported", waitlistStage: "growth" },
  L3: { name: "Timberline", band: "$1M to $10M", verify: "Optional verify", waitlistStage: "growth" },
  L4: { name: "Alpine", band: "$10M to $100M", verify: "Verified badge", waitlistStage: "growth" },
  L5: { name: "14er", band: "$100M+ / Exit", verify: "Verified badge", waitlistStage: "growth" },
};

export function isTierId(value: string | null | undefined): value is TierId {
  return value !== undefined && value !== null && Object.hasOwn(TIER_SPECS, value);
}

export function normalizeTrack(value: string | null | undefined): ProgressionTrack {
  return value === "capital" ? "capital" : "revenue";
}

export function trackLabel(track: ProgressionTrack): string {
  return track === "capital" ? "Capital-Led Crest" : "Revenue-Led Crest";
}

export function waitlistHref(tier: TierId, track: ProgressionTrack): string {
  return `/founders/?level=${tier}&track=${track}#waitlist`;
}

export function wireFounderLevels(root: Element | Document = document): { select: (tier: TierId, track: ProgressionTrack) => void } {
  let selectedTier: TierId = "L0";
  let selectedTrack: ProgressionTrack = "revenue";
  const titleEl = root.querySelector<HTMLElement>("[data-level-title]");
  const bandEl = root.querySelector<HTMLElement>("[data-level-band]");
  const ctaEl = root.querySelector<HTMLAnchorElement>("[data-level-cta]");
  const tierBtns = [...root.querySelectorAll<HTMLButtonElement>("[data-tier]")];
  const trackBtns = [...root.querySelectorAll<HTMLButtonElement>("[data-level-track]")];

  const sync = () => {
    const info = TIER_SPECS[selectedTier];
    if (titleEl) titleEl.textContent = `${selectedTier} ${info.name} (${trackLabel(selectedTrack)})`;
    if (bandEl) bandEl.textContent = `${info.band} · ${info.verify} · Crest only (no private $$ shown)`;
    if (ctaEl) ctaEl.setAttribute("href", waitlistHref(selectedTier, selectedTrack));
    for (const b of tierBtns) {
      const on = b.dataset.tier === selectedTier;
      b.classList.toggle("tier-btn--on", on);
      b.setAttribute("aria-pressed", String(on));
    }
    for (const b of trackBtns) {
      const on = b.dataset.levelTrack === selectedTrack;
      b.classList.toggle("pill--on", on);
      b.setAttribute("aria-pressed", String(on));
    }
  };

  for (const b of tierBtns) {
    b.addEventListener("click", () => {
      if (isTierId(b.dataset.tier)) {
        selectedTier = b.dataset.tier;
        sync();
      }
    });
  }
  for (const b of trackBtns) {
    b.addEventListener("click", () => {
      selectedTrack = normalizeTrack(b.dataset.levelTrack);
      sync();
    });
  }
  return {
    select: (tier, track) => {
      selectedTier = tier;
      selectedTrack = track;
      sync();
    },
  };
}

export function applyLevelQueryToWaitlist(form: HTMLFormElement, root: Element | Document, search: string): WaitlistStageId | null {
  const params = new URLSearchParams(search);
  const rawLevel = params.get("level")?.toUpperCase();
  if (!isTierId(rawLevel)) return null;
  const track = normalizeTrack(params.get("track"));
  const info = TIER_SPECS[rawLevel];
  const stageEl = form.elements.namedItem("stage");
  if (stageEl instanceof HTMLSelectElement && !stageEl.value) {
    stageEl.value = info.waitlistStage;
  }
  const banner = root.querySelector<HTMLElement>("[data-crest-preview]");
  if (banner) {
    banner.textContent = `Selected stage preview: ${rawLevel} ${info.name} (${trackLabel(track)}). Only your stage category is sent.`;
    banner.hidden = false;
  }
  return info.waitlistStage;
}
