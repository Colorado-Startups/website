// Founder ascent tiers (Brand Decision 131, Colorado-Startups/website#163)
// and waitlist stage mapping. Kept runtime-agnostic so DOM tests and
// WaitlistForm share the exact same tier definitions without raw dollars.
import { fireRiveTrigger } from "../media/rive-loader";

export type TierId = "L0" | "L1" | "L2" | "L3" | "L4" | "L5";
export type ProgressionTrack = "revenue" | "capital";
export type WaitlistStageId = "idea" | "launch" | "growth";

export interface TierSpec {
  label: string;
  name: string;
  band: string;
  verify: string;
  waitlistStage: WaitlistStageId;
}

export interface TierAscentPoint {
  index: number;
  progress: number;
  x: number;
  y: number;
  elevation: string;
  crest: string;
}

export const TIER_ORDER: readonly TierId[] = ["L0", "L1", "L2", "L3", "L4", "L5"];

export const TIER_SPECS: Record<TierId, TierSpec> = {
  L0: { label: "Level 0", name: "Trailhead", band: "$0 to $10K", verify: "Self-reported", waitlistStage: "idea" },
  L1: { label: "Level 1", name: "Foothills", band: "$10K to $200K", verify: "Self-reported", waitlistStage: "launch" },
  L2: { label: "Level 2", name: "Basecamp", band: "$200K to $1M", verify: "Self-reported", waitlistStage: "growth" },
  L3: { label: "Level 3", name: "Timberline", band: "$1M to $10M", verify: "Optional verify", waitlistStage: "growth" },
  L4: { label: "Level 4", name: "Alpine", band: "$10M to $100M", verify: "Verified badge", waitlistStage: "growth" },
  L5: { label: "Level 5", name: "14er", band: "$100M+ / Exit", verify: "Verified badge", waitlistStage: "growth" },
};

export const TIER_ASCENT: Record<TierId, TierAscentPoint> = {
  L0: { index: 0, progress: 0, x: 84, y: 178, elevation: "5,280 ft", crest: "/art/brand/ascent/l0-trailhead.svg" },
  L1: { index: 1, progress: 0.2, x: 236, y: 154, elevation: "7,500 ft", crest: "/art/brand/ascent/l1-foothills.svg" },
  L2: { index: 2, progress: 0.4, x: 396, y: 130, elevation: "9,800 ft", crest: "/art/brand/ascent/l2-basecamp.svg" },
  L3: { index: 3, progress: 0.6, x: 558, y: 102, elevation: "11,500 ft", crest: "/art/brand/ascent/l3-timberline.svg" },
  L4: { index: 4, progress: 0.8, x: 720, y: 74, elevation: "12,800 ft", crest: "/art/brand/ascent/l4-alpine.svg" },
  L5: { index: 5, progress: 1, x: 876, y: 42, elevation: "14,440 ft", crest: "/art/brand/ascent/l5-14er.svg" },
};

export function isTierId(value: string | null | undefined): value is TierId {
  return value !== undefined && value !== null && Object.hasOwn(TIER_SPECS, value);
}

export function normalizeTrack(value: string | null | undefined): ProgressionTrack {
  const norm = (value ?? "").trim().toLowerCase();
  return norm === "capital" || norm === "capital_led" || norm === "capital-led" ? "capital" : "revenue";
}

export function trackLabel(track: ProgressionTrack): string {
  return track === "capital" ? "Capital-Led Crest" : "Revenue-Led Crest";
}

export function waitlistHref(tier: TierId, track: ProgressionTrack): string {
  return `/founders/?level=${tier}&track=${track}#waitlist`;
}

export function guildHref(tier: TierId, track: ProgressionTrack): string {
  return `https://guild.coloradostartups.org/?level=${tier}&track=${track}`;
}

export function wireFounderLevels(
  root: Element | Document = document,
  initialSearch?: string,
): { select: (tier: TierId, track: ProgressionTrack) => void } {
  let selectedTier: TierId = "L0";
  let selectedTrack: ProgressionTrack = "revenue";
  if (initialSearch) {
    const params = new URLSearchParams(initialSearch);
    const rawLevel = params.get("level")?.trim().toUpperCase();
    if (isTierId(rawLevel)) {
      selectedTier = rawLevel;
      selectedTrack = normalizeTrack(params.get("track"));
    }
  }
  const titleEl = root.querySelector<HTMLElement>("[data-level-title]");
  const bandEl = root.querySelector<HTMLElement>("[data-level-band]");
  const ctaEl = root.querySelector<HTMLAnchorElement>("[data-level-cta]");
  const guildCtaEl = root.querySelector<HTMLAnchorElement>("[data-guild-cta]");
  const tierBtns = [...root.querySelectorAll<HTMLButtonElement>("[data-tier]")];
  const trackBtns = [...root.querySelectorAll<HTMLButtonElement>("[data-level-track]")];
  const stageEl = root.querySelector<HTMLElement>("[data-ascent-stage]");
  const beaconEl = root.querySelector<Element>("[data-ascent-beacon]");
  const elevationEl = root.querySelector<Element>("[data-ascent-elevation]");
  const waypoints = [...root.querySelectorAll<Element>("[data-waypoint]")];
  const bgRive = root.querySelector<HTMLElement>('[data-ascent-rive] [data-rive-canvas], [data-rive-scene="hero-golden"]');
  const crestWrap = root.querySelector<HTMLElement>("[data-ascent-crest]");
  const crestImg = root.querySelector<HTMLImageElement>("[data-ascent-crest-img]");

  const sync = (animate = false) => {
    const info = TIER_SPECS[selectedTier];
    const ascent = TIER_ASCENT[selectedTier];
    if (titleEl) titleEl.textContent = `${info.label} ${info.name} (${trackLabel(selectedTrack)})`;
    if (bandEl) bandEl.textContent = `${info.band} · ${info.verify} · Crest only (no private $$ shown)`;
    if (ctaEl) ctaEl.setAttribute("href", waitlistHref(selectedTier, selectedTrack));
    if (guildCtaEl) guildCtaEl.setAttribute("href", guildHref(selectedTier, selectedTrack));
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
    if (stageEl) {
      stageEl.dataset.activeTier = selectedTier;
      stageEl.dataset.activeTrack = selectedTrack;
      stageEl.style.setProperty("--ascent-progress", String(ascent.progress));
      if (beaconEl) beaconEl.setAttribute("transform", `translate(${ascent.x} ${ascent.y})`);
      if (elevationEl) elevationEl.textContent = ascent.elevation;
      for (const wp of waypoints) {
        const wpTier = wp.getAttribute("data-waypoint");
        if (!isTierId(wpTier)) continue;
        const wpIndex = TIER_ASCENT[wpTier].index;
        const state = wpIndex === ascent.index ? "active" : wpIndex < ascent.index ? "reached" : "ahead";
        wp.setAttribute("data-state", state);
      }
    }
    if (crestWrap) crestWrap.dataset.crestTier = selectedTier;
    if (crestImg) crestImg.setAttribute("src", ascent.crest);
    if (animate) {
      fireRiveTrigger(bgRive, "replay");
    }
  };

  sync(false);

  for (const b of tierBtns) {
    b.addEventListener("click", () => {
      if (isTierId(b.dataset.tier)) {
        selectedTier = b.dataset.tier;
        sync(true);
      }
    });
  }
  for (const b of trackBtns) {
    b.addEventListener("click", () => {
      selectedTrack = normalizeTrack(b.dataset.levelTrack);
      sync(true);
    });
  }
  return {
    select: (tier, track) => {
      selectedTier = tier;
      selectedTrack = track;
      sync(true);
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
    banner.textContent = `Selected stage preview: ${info.label} ${info.name} (${trackLabel(track)}). Only your stage category is sent.`;
    banner.hidden = false;
  }
  return info.waitlistStage;
}
