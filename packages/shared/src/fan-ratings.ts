// Fan favorite rating contracts and pure scoring helpers. Ratings use a 1 to
// 5 scale. No word for the person submitting a rating is stored in the public
// aggregate; only the count and scores leave the private intake.

import * as z from "zod";

import { SlugSchema } from "./resource";

export interface RatingCriterion {
  readonly id: string;
  readonly label: string;
  readonly weight: number;
  readonly lowAnchor: string;
  readonly highAnchor: string;
}

export const STARTUP_CRITERIA: readonly RatingCriterion[] = [
  { id: "product_innovation", label: "Product Magic & Craft", weight: 0.2, lowAnchor: "Vaporware", highAnchor: "Users would riot if it vanished" },
  { id: "customer_traction", label: "Real Customer Love", weight: 0.2, lowAnchor: "Just LinkedIn hype", highAnchor: "Word-of-mouth wildfire" },
  { id: "founder_grit", label: "Founder Grit", weight: 0.15, lowAnchor: "Folds at first bump", highAnchor: "Ships through thin air" },
  { id: "colorado_impact", label: "World & Colorado Good", weight: 0.15, lowAnchor: "Net drain", highAnchor: "Lifts the whole state" },
  { id: "team_culture", label: "Dream Team Culture", weight: 0.1, lowAnchor: "Burnout factory", highAnchor: "Friends beg to work here" },
  { id: "market_ambition", label: "Bold Bet", weight: 0.1, lowAnchor: "Tiny copycat", highAnchor: "Category-defining swing" },
  { id: "momentum", label: "Shipping Velocity", weight: 0.1, lowAnchor: "Stuck in neutral", highAnchor: "Shipping every week" },
] as const;

export const INVESTOR_CRITERIA: readonly RatingCriterion[] = [
  { id: "founder_friendliness", label: "Clean Terms & Fair Play", weight: 0.2, lowAnchor: "Predatory traps", highAnchor: "Textbook founder-friendly" },
  { id: "process_speed", label: "Fast No, Clear Yes", weight: 0.15, lowAnchor: "Ghosted for months", highAnchor: "Clear decision on schedule" },
  { id: "post_invest_support", label: "In-the-Trenches Backup", weight: 0.15, lowAnchor: "Vanishes post-wire", highAnchor: "First call when things break" },
  { id: "colorado_commitment", label: "Colorado Roots & Good", weight: 0.15, lowAnchor: "Flyover tourist", highAnchor: "Shows up for local founders" },
  { id: "domain_insight", label: "Smart Money", weight: 0.15, lowAnchor: "Generic MBA cliches", highAnchor: "Sharp sector edge" },
  { id: "follow_on_network", label: "Follow-On Firepower", weight: 0.1, lowAnchor: "Dead-end cap table", highAnchor: "Opens next-round doors" },
  { id: "communication_trust", label: "Straight Shooter", weight: 0.1, lowAnchor: "Boardroom politics", highAnchor: "Radical candor and trust" },
] as const;

export const ANGEL_INVESTOR_CRITERIA: readonly RatingCriterion[] = [
  { id: "founder_friendliness", label: "First-Check Conviction & Fair Terms", weight: 0.2, lowAnchor: "Heavy strings attached", highAnchor: "Simple SAFE, pure belief" },
  { id: "decision_speed", label: "Quick, Clean Check", weight: 0.15, lowAnchor: "Endless coffee chats", highAnchor: "Decides fast, wires on time" },
  { id: "hands_on_help", label: "Speed-Dial Intros", weight: 0.15, lowAnchor: "All talk, no intros", highAnchor: "Unlocks customers in one text" },
  { id: "world_impact", label: "Good-Karma Human", weight: 0.15, lowAnchor: "Extractive vibe", highAnchor: "Pays it forward everywhere" },
  { id: "domain_operator_insight", label: "Scar-Tissue Wisdom", weight: 0.15, lowAnchor: "Backseat driver", highAnchor: "Real operator playbook" },
  { id: "follow_on_network", label: "Co-Investor Pull", weight: 0.1, lowAnchor: "Solo dead end", highAnchor: "Rallies top angels and seeds" },
  { id: "communication_trust", label: "Zero-Ego Candor", weight: 0.1, lowAnchor: "High-maintenance ego", highAnchor: "Low drama, high trust" },
] as const;

export const SPONSOR_CRITERIA: readonly RatingCriterion[] = [
  { id: "founder_value", label: "Real Founder Perks", weight: 0.2, lowAnchor: "Swag nobody wants", highAnchor: "Meaningful credits, cash, or space" },
  { id: "program_backing", label: "Year-Round Backing", weight: 0.2, lowAnchor: "One banner drop", highAnchor: "Shows up all year long" },
  { id: "low_pitch_respect", label: "Zero-Spam Respect", weight: 0.15, lowAnchor: "Cold-pitch ambush", highAnchor: "Supports the room, never spams" },
  { id: "grassroots_commitment", label: "Grassroots Heart", weight: 0.15, lowAnchor: "Logo-only PR play", highAnchor: "Genuinely backs local builders" },
  { id: "mentor_access", label: "Beyond-the-Check Access", weight: 0.1, lowAnchor: "Check only", highAnchor: "Brings experts and warm intros" },
  { id: "regional_reach", label: "Statewide Love", weight: 0.1, lowAnchor: "One zip code only", highAnchor: "Reaches across Colorado regions" },
  { id: "reliability", label: "Keeps Promises", weight: 0.1, lowAnchor: "Chasing invoices", highAnchor: "Delivers on time, every time" },
] as const;

export const MENTOR_CRITERIA: readonly RatingCriterion[] = [
  { id: "world_impact", label: "Good-Karma Energy", weight: 0.2, lowAnchor: "Self-promoting", highAnchor: "Builds founders for the long haul" },
  { id: "goodwill_generosity", label: "No-Strings Generosity", weight: 0.2, lowAnchor: "Hidden sales pitch", highAnchor: "Gives freely, asks nothing back" },
  { id: "founder_benefit", label: "Real Founder Wins", weight: 0.15, lowAnchor: "Nice chat, zero impact", highAnchor: "Changed the company trajectory" },
  { id: "actionable_guidance", label: "Unstuck Factor", weight: 0.15, lowAnchor: "Vague platitudes", highAnchor: "Tactics you can use Monday" },
  { id: "colorado_commitment", label: "Colorado Connector", weight: 0.1, lowAnchor: "Siloed", highAnchor: "Plugs you into the right locals" },
  { id: "responsiveness", label: "Shows Up", weight: 0.1, lowAnchor: "Flakes on office hours", highAnchor: "Replies fast, follows through" },
  { id: "inclusivity_trust", label: "Warm, Candid Room", weight: 0.1, lowAnchor: "Gatekeeps newcomers", highAnchor: "Safe, honest space for all" },
] as const;

export const ECON_DEV_CRITERIA: readonly RatingCriterion[] = [
  { id: "founder_access", label: "Red-Tape Buster", weight: 0.2, lowAnchor: "Endless forms and runaround", highAnchor: "Easy door, free practical help" },
  { id: "capital_navigation", label: "Grant & Capital GPS", weight: 0.2, lowAnchor: "Links to broken PDFs", highAnchor: "Hands-on grant and loan wins" },
  { id: "practical_outcomes", label: "Real Local Outcomes", weight: 0.15, lowAnchor: "Check-the-box workshop", highAnchor: "Measurable jobs and revenue" },
  { id: "world_impact", label: "Community Vitality", weight: 0.15, lowAnchor: "Status quo", highAnchor: "Visibly strengthens the region" },
  { id: "responsiveness", label: "Calls Back Fast", weight: 0.1, lowAnchor: "Voicemail black hole", highAnchor: "Prompt human follow-through" },
  { id: "rural_reach", label: "Rural & Statewide Reach", weight: 0.1, lowAnchor: "Metro-only focus", highAnchor: "Shows up in every county" },
  { id: "transparency_trust", label: "Public Good & Trust", weight: 0.1, lowAnchor: "Opaque favorites", highAnchor: "Fair, open, mission-first" },
] as const;

export const CONTRIBUTOR_CRITERIA: readonly RatingCriterion[] = [
  { id: "world_impact", label: "Open-State Impact", weight: 0.2, lowAnchor: "Drive-by noise", highAnchor: "Powers tools every founder uses" },
  { id: "code_craft", label: "Clean Craft & Debt Slayer", weight: 0.2, lowAnchor: "Fragile hacks", highAnchor: "Crisp code and bold deletions" },
  { id: "constructive_reviews", label: "Unblocker PR Reviews", weight: 0.15, lowAnchor: "Nitpick gatekeeper", highAnchor: "Kind reviews that get PRs shipped" },
  { id: "docs_clarity", label: "Crystal-Clear Docs & Tests", weight: 0.15, lowAnchor: "Zero context", highAnchor: "Leaves repos easier to grok" },
  { id: "colorado_ecosystem", label: "Colorado Builder Pride", weight: 0.1, lowAnchor: "Disconnected", highAnchor: "Champions local open source" },
  { id: "responsiveness", label: "Reliable Shipper", weight: 0.1, lowAnchor: "Drops and disappears", highAnchor: "Follows through to green CI" },
  { id: "inclusivity_trust", label: "Welcoming Teammate", weight: 0.1, lowAnchor: "Intimidating", highAnchor: "Helps newcomers land PR #1" },
] as const;

export const BAYESIAN_MIN_RATINGS = 10;
export const INVESTOR_RATING_MIN_PUBLIC = 5;
export const INVESTOR_DECAY_HALF_LIFE_MONTHS = 24;
export const FAN_RATING_MIN = 1;
export const FAN_RATING_MAX = 5;
export const BAYESIAN_PRIOR_MEAN = (FAN_RATING_MIN + FAN_RATING_MAX) / 2;

export const INVESTOR_VISIBILITY_MODES = ["top-public", "full-public"] as const;
export type InvestorVisibilityMode = (typeof INVESTOR_VISIBILITY_MODES)[number];
export const DEFAULT_INVESTOR_VISIBILITY_MODE: InvestorVisibilityMode = "top-public";

export type KarmaTierMascotId = "titan" | "dwarf" | "gnome" | "gremlin" | "goblin";

export interface KarmaTierMascot {
  readonly id: KarmaTierMascotId;
  readonly label: string;
  readonly prismHue: string;
  readonly summary: string;
}

export const KARMA_TIER_MASCOTS: readonly KarmaTierMascot[] = [
  {
    id: "titan",
    label: "Titan",
    prismHue: "Aspen Gold",
    summary: "Towering sunlit Colympus Titan in carved sandstone and Aspen Gold armor with prism rays.",
  },
  {
    id: "dwarf",
    label: "Dwarf",
    prismHue: "Bluebird",
    summary: "Heroic, warm-smiling Colorado Mountain Dwarf in Bluebird and brass forge gear.",
  },
  {
    id: "gnome",
    label: "Gnome",
    prismHue: "Meadow",
    summary: "Cheerful brass-goggled Gnome tinkerer with surveyor's compass and blueprint.",
  },
  {
    id: "gremlin",
    label: "Gremlin",
    prismHue: "Alpenglow",
    summary: "Goofy, frazzled aviation-style Gremlin in crooked goggles tangled in loose gears and spilled coffee.",
  },
  {
    id: "goblin",
    label: "Goblin",
    prismHue: "Red Rocks",
    summary: "Comedic smug-then-tripping loser Goblin slipping on a pebble with fake gold, spam flyers, or red tape.",
  },
] as const;

export interface InvestorRatingTier {
  readonly id: "peak-backer" | "basecamp-ally" | "trail-partner" | "rocky-path" | "greedy-goblin";
  readonly label: string;
  readonly mascot: KarmaTierMascotId;
  readonly mascotLabel: string;
  readonly min: number;
  readonly max: number;
  readonly tone: "positive" | "neutral" | "caution";
  readonly publicDefault: boolean;
  readonly summary: string;
}

export const INVESTOR_RATING_TIERS: readonly InvestorRatingTier[] = [
  {
    id: "peak-backer",
    label: "Backer Titan",
    mascot: "titan",
    mascotLabel: "Titan",
    min: 4.3,
    max: 5.0,
    tone: "positive",
    publicDefault: true,
    summary: "Standout founder-friendly terms, responsiveness, and follow-through.",
  },
  {
    id: "basecamp-ally",
    label: "Ally Dwarf",
    mascot: "dwarf",
    mascotLabel: "Dwarf",
    min: 3.6,
    max: 4.29,
    tone: "positive",
    publicDefault: true,
    summary: "Supportive partner with reliable communication and Colorado engagement.",
  },
  {
    id: "trail-partner",
    label: "Partner Gnome",
    mascot: "gnome",
    mascotLabel: "Gnome",
    min: 2.8,
    max: 3.59,
    tone: "neutral",
    publicDefault: true,
    summary: "Solid standard investor experience with mixed speed or support.",
  },
  {
    id: "rocky-path",
    label: "Slow-Walk Gremlin",
    mascot: "gremlin",
    mascotLabel: "Gremlin",
    min: 2.0,
    max: 2.79,
    tone: "caution",
    publicDefault: false,
    summary: "Reported friction in responsiveness, terms, or founder alignment.",
  },
  {
    id: "greedy-goblin",
    label: "Greedy Goblin",
    mascot: "goblin",
    mascotLabel: "Goblin",
    min: 1.0,
    max: 1.99,
    tone: "caution",
    publicDefault: false,
    summary: "Persistent founder-reported red flags; gated to verified founders on guild.coloradostartups.org.",
  },
] as const;

/** Maps a verified score on the 1 to 5 scale to its Founder Rating Tier. */
export function investorTierForScore(score: number): InvestorRatingTier {
  if (!Number.isFinite(score) || score < FAN_RATING_MIN || score > FAN_RATING_MAX) {
    throw new Error(`score must be between ${FAN_RATING_MIN} and ${FAN_RATING_MAX}`);
  }
  if (score >= 4.3) return INVESTOR_RATING_TIERS[0]!;
  if (score >= 3.6) return INVESTOR_RATING_TIERS[1]!;
  if (score >= 2.8) return INVESTOR_RATING_TIERS[2]!;
  if (score >= 2.0) return INVESTOR_RATING_TIERS[3]!;
  return INVESTOR_RATING_TIERS[4]!;
}

/** Exponential recency weight with a 24-month default half-life. */
export function recencyDecayWeight(monthsAgo: number, halfLifeMonths = INVESTOR_DECAY_HALF_LIFE_MONTHS): number {
  if (!Number.isFinite(monthsAgo) || monthsAgo < 0) throw new Error("monthsAgo must be nonnegative");
  if (!Number.isFinite(halfLifeMonths) || halfLifeMonths <= 0) throw new Error("halfLifeMonths must be positive");
  return Math.pow(0.5, monthsAgo / halfLifeMonths);
}

/** Computes a recency-decayed weighted mean across verified ratings, or null when empty. */
export function decayedWeightedMean(
  entries: readonly { score: number; monthsAgo: number }[],
  halfLifeMonths = INVESTOR_DECAY_HALF_LIFE_MONTHS,
): number | null {
  if (entries.length === 0) return null;
  let weightedSum = 0;
  let totalWeight = 0;
  for (const entry of entries) {
    if (!Number.isFinite(entry.score) || entry.score < FAN_RATING_MIN || entry.score > FAN_RATING_MAX) {
      throw new Error(`score must be between ${FAN_RATING_MIN} and ${FAN_RATING_MAX}`);
    }
    const weight = recencyDecayWeight(entry.monthsAgo, halfLifeMonths);
    weightedSum += entry.score * weight;
    totalWeight += weight;
  }
  return totalWeight > 0 ? Math.max(FAN_RATING_MIN, Math.min(FAN_RATING_MAX, weightedSum / totalWeight)) : null;
}

/** Returns true when a firm meets the minimum public count and visibility policy for its tier. */
export function isInvestorTierVisible(
  tier: InvestorRatingTier,
  ratingsCount: number,
  mode: InvestorVisibilityMode = DEFAULT_INVESTOR_VISIBILITY_MODE,
): boolean {
  if (!Number.isInteger(ratingsCount) || ratingsCount < INVESTOR_RATING_MIN_PUBLIC) return false;
  return mode === "full-public" || tier.publicDefault;
}

type Criterion = { readonly id: string; readonly weight: number };
export const FAN_RATING_TARGET_TYPES = [
  "startup",
  "investor",
  "angel-investor",
  "sponsor",
  "mentor",
  "economic-development",
  "contributor",
] as const;
export type FanRatingTargetType = (typeof FAN_RATING_TARGET_TYPES)[number];

/** The weighted mean for one complete set of criterion ratings. Throws when a criterion is missing. */
export function weightedScore(criteria: readonly Criterion[], ratings: Readonly<Record<string, number>>): number {
  return criteria.reduce((sum, criterion) => {
    const rating = ratings[criterion.id];
    if (typeof rating !== "number" || !Number.isFinite(rating)) throw new Error(`missing rating: ${criterion.id}`);
    return sum + rating * criterion.weight;
  }, 0);
}

/** A Bayesian average pulled toward the board mean until a target has enough ratings. */
export function bayesianScore(rawAvg: number, count: number, boardMean: number, m = BAYESIAN_MIN_RATINGS): number {
  if (!Number.isFinite(rawAvg) || !Number.isFinite(boardMean)) throw new Error("scores must be finite");
  if (!Number.isInteger(count) || count < 0) throw new Error("count must be a nonnegative integer");
  if (!Number.isFinite(m) || m <= 0) throw new Error("m must be positive");
  return (count * rawAvg + m * boardMean) / (count + m);
}

const BOARD_TIER_OVERRIDES: Readonly<
  Record<Exclude<FanRatingTargetType, "investor">, readonly InvestorRatingTier[]>
> = {
  startup: [
    {
      id: "peak-backer",
      label: "Rocket Titan",
      mascot: "titan",
      mascotLabel: "Titan",
      min: 4.3,
      max: 5.0,
      tone: "positive",
      publicDefault: true,
      summary: "Breakout product love, grit, and real momentum across Colorado.",
    },
    {
      id: "basecamp-ally",
      label: "Builder Dwarf",
      mascot: "dwarf",
      mascotLabel: "Dwarf",
      min: 3.6,
      max: 4.29,
      tone: "positive",
      publicDefault: true,
      summary: "Strong product, loyal customers, and a healthy team culture.",
    },
    {
      id: "trail-partner",
      label: "Tinker Gnome",
      mascot: "gnome",
      mascotLabel: "Gnome",
      min: 2.8,
      max: 3.59,
      tone: "neutral",
      publicDefault: true,
      summary: "Solid traction and steady progress with room to break out.",
    },
    {
      id: "rocky-path",
      label: "Bug Gremlin",
      mascot: "gremlin",
      mascotLabel: "Gremlin",
      min: 2.0,
      max: 2.79,
      tone: "caution",
      publicDefault: false,
      summary: "Reported bumps in product delivery, culture, or traction.",
    },
    {
      id: "greedy-goblin",
      label: "Hype Goblin",
      mascot: "goblin",
      mascotLabel: "Goblin",
      min: 1.0,
      max: 1.99,
      tone: "caution",
      publicDefault: false,
      summary: "Persistent community red flags; gated to verified members on guild.coloradostartups.org.",
    },
  ],
  "angel-investor": [
    {
      id: "peak-backer",
      label: "Angel Titan",
      mascot: "titan",
      mascotLabel: "Titan",
      min: 4.3,
      max: 5.0,
      tone: "positive",
      publicDefault: true,
      summary: "Fast conviction, clean checks, and speed-dial founder help.",
    },
    {
      id: "basecamp-ally",
      label: "First-Check Dwarf",
      mascot: "dwarf",
      mascotLabel: "Dwarf",
      min: 3.6,
      max: 4.29,
      tone: "positive",
      publicDefault: true,
      summary: "Supportive angel with warm intros and zero-ego candor.",
    },
    {
      id: "trail-partner",
      label: "Seed Gnome",
      mascot: "gnome",
      mascotLabel: "Gnome",
      min: 2.8,
      max: 3.59,
      tone: "neutral",
      publicDefault: true,
      summary: "Helpful personal backer with lighter hands-on involvement.",
    },
    {
      id: "rocky-path",
      label: "Flaky Gremlin",
      mascot: "gremlin",
      mascotLabel: "Gremlin",
      min: 2.0,
      max: 2.79,
      tone: "caution",
      publicDefault: false,
      summary: "Reported friction on speed, terms, or follow-through.",
    },
    {
      id: "greedy-goblin",
      label: "Ghost Goblin",
      mascot: "goblin",
      mascotLabel: "Goblin",
      min: 1.0,
      max: 1.99,
      tone: "caution",
      publicDefault: false,
      summary: "Persistent founder-reported red flags; gated to verified founders on guild.coloradostartups.org.",
    },
  ],
  mentor: [
    {
      id: "peak-backer",
      label: "Guide Titan",
      mascot: "titan",
      mascotLabel: "Titan",
      min: 4.3,
      max: 5.0,
      tone: "positive",
      publicDefault: true,
      summary: "Generous, no-strings guidance that gets founders unstuck fast.",
    },
    {
      id: "basecamp-ally",
      label: "Mentor Dwarf",
      mascot: "dwarf",
      mascotLabel: "Dwarf",
      min: 3.6,
      max: 4.29,
      tone: "positive",
      publicDefault: true,
      summary: "Dependable advisor with practical help and warm local intros.",
    },
    {
      id: "trail-partner",
      label: "Advisor Gnome",
      mascot: "gnome",
      mascotLabel: "Gnome",
      min: 2.8,
      max: 3.59,
      tone: "neutral",
      publicDefault: true,
      summary: "Helpful sessions with mixed follow-through or depth.",
    },
    {
      id: "rocky-path",
      label: "Foggy Gremlin",
      mascot: "gremlin",
      mascotLabel: "Gremlin",
      min: 2.0,
      max: 2.79,
      tone: "caution",
      publicDefault: false,
      summary: "Reported friction in responsiveness or practical value.",
    },
    {
      id: "greedy-goblin",
      label: "Pitch Goblin",
      mascot: "goblin",
      mascotLabel: "Goblin",
      min: 1.0,
      max: 1.99,
      tone: "caution",
      publicDefault: false,
      summary: "Persistent hidden-pitch or trust concerns; gated to verified founders on guild.coloradostartups.org.",
    },
  ],
  sponsor: [
    {
      id: "peak-backer",
      label: "Patron Titan",
      mascot: "titan",
      mascotLabel: "Titan",
      min: 4.3,
      max: 5.0,
      tone: "positive",
      publicDefault: true,
      summary: "Real founder perks, year-round backing, and zero-spam respect.",
    },
    {
      id: "basecamp-ally",
      label: "Perks Dwarf",
      mascot: "dwarf",
      mascotLabel: "Dwarf",
      min: 3.6,
      max: 4.29,
      tone: "positive",
      publicDefault: true,
      summary: "Reliable community sponsor with strong local follow-through.",
    },
    {
      id: "trail-partner",
      label: "Event Gnome",
      mascot: "gnome",
      mascotLabel: "Gnome",
      min: 2.8,
      max: 3.59,
      tone: "neutral",
      publicDefault: true,
      summary: "Helpful event support with lighter year-round engagement.",
    },
    {
      id: "rocky-path",
      label: "Banner Gremlin",
      mascot: "gremlin",
      mascotLabel: "Gremlin",
      min: 2.0,
      max: 2.79,
      tone: "caution",
      publicDefault: false,
      summary: "Reported friction in perks value, pitch pressure, or follow-through.",
    },
    {
      id: "greedy-goblin",
      label: "Spam Goblin",
      mascot: "goblin",
      mascotLabel: "Goblin",
      min: 1.0,
      max: 1.99,
      tone: "caution",
      publicDefault: false,
      summary: "Persistent founder-reported red flags; gated to verified founders on guild.coloradostartups.org.",
    },
  ],
  "economic-development": [
    {
      id: "peak-backer",
      label: "Civic Titan",
      mascot: "titan",
      mascotLabel: "Titan",
      min: 4.3,
      max: 5.0,
      tone: "positive",
      publicDefault: true,
      summary: "Low red tape, real grant wins, and strong regional reach.",
    },
    {
      id: "basecamp-ally",
      label: "Grant Dwarf",
      mascot: "dwarf",
      mascotLabel: "Dwarf",
      min: 3.6,
      max: 4.29,
      tone: "positive",
      publicDefault: true,
      summary: "Responsive, practical no-cost guidance for local businesses.",
    },
    {
      id: "trail-partner",
      label: "Office Gnome",
      mascot: "gnome",
      mascotLabel: "Gnome",
      min: 2.8,
      max: 3.59,
      tone: "neutral",
      publicDefault: true,
      summary: "Useful public programs with slower turnaround or mixed reach.",
    },
    {
      id: "rocky-path",
      label: "Red-Tape Gremlin",
      mascot: "gremlin",
      mascotLabel: "Gremlin",
      min: 2.0,
      max: 2.79,
      tone: "caution",
      publicDefault: false,
      summary: "Reported friction in responsiveness, access, or bureaucracy.",
    },
    {
      id: "greedy-goblin",
      label: "Paperwork Goblin",
      mascot: "goblin",
      mascotLabel: "Goblin",
      min: 1.0,
      max: 1.99,
      tone: "caution",
      publicDefault: false,
      summary: "Persistent community concerns; gated to verified members on guild.coloradostartups.org.",
    },
  ],
  contributor: [
    {
      id: "peak-backer",
      label: "Shipper Titan",
      mascot: "titan",
      mascotLabel: "Titan",
      min: 4.3,
      max: 5.0,
      tone: "positive",
      publicDefault: true,
      summary: "Clean craft, unblocking reviews, and standout open-source leadership.",
    },
    {
      id: "basecamp-ally",
      label: "Craft Dwarf",
      mascot: "dwarf",
      mascotLabel: "Dwarf",
      min: 3.6,
      max: 4.29,
      tone: "positive",
      publicDefault: true,
      summary: "Reliable code, clear docs, and welcoming collaboration.",
    },
    {
      id: "trail-partner",
      label: "Commit Gnome",
      mascot: "gnome",
      mascotLabel: "Gnome",
      min: 2.8,
      max: 3.59,
      tone: "neutral",
      publicDefault: true,
      summary: "Steady helpful contributions across Colorado Startups repos.",
    },
    {
      id: "rocky-path",
      label: "Merge Gremlin",
      mascot: "gremlin",
      mascotLabel: "Gremlin",
      min: 2.0,
      max: 2.79,
      tone: "caution",
      publicDefault: false,
      summary: "Reported friction in code follow-through or review tone.",
    },
    {
      id: "greedy-goblin",
      label: "Nitpick Goblin",
      mascot: "goblin",
      mascotLabel: "Goblin",
      min: 1.0,
      max: 1.99,
      tone: "caution",
      publicDefault: false,
      summary: "Persistent community conduct or quality red flags.",
    },
  ],
};

/** Returns the 5-tier Karma rubric tailored to the given leaderboard target type. */
export function tiersFor(targetType: FanRatingTargetType): readonly InvestorRatingTier[] {
  if (targetType === "investor") return INVESTOR_RATING_TIERS;
  return BOARD_TIER_OVERRIDES[targetType];
}

/** Maps a verified score on the 1 to 5 scale to the board-tailored Karma tier. */
export function tierForTargetScore(targetType: FanRatingTargetType, score: number): InvestorRatingTier {
  if (!Number.isFinite(score) || score < FAN_RATING_MIN || score > FAN_RATING_MAX) {
    throw new Error(`score must be between ${FAN_RATING_MIN} and ${FAN_RATING_MAX}`);
  }
  const boardTiers = tiersFor(targetType);
  if (score >= 4.3) return boardTiers[0]!;
  if (score >= 3.6) return boardTiers[1]!;
  if (score >= 2.8) return boardTiers[2]!;
  if (score >= 2.0) return boardTiers[3]!;
  return boardTiers[4]!;
}

const RatingValueSchema = z.number().min(FAN_RATING_MIN).max(FAN_RATING_MAX);
const RatingsSchema = z.record(z.string(), RatingValueSchema);
export function criteriaFor(targetType: FanRatingTargetType): readonly RatingCriterion[] {
  if (targetType === "startup") return STARTUP_CRITERIA;
  if (targetType === "investor") return INVESTOR_CRITERIA;
  if (targetType === "angel-investor") return ANGEL_INVESTOR_CRITERIA;
  if (targetType === "mentor") return MENTOR_CRITERIA;
  if (targetType === "economic-development") return ECON_DEV_CRITERIA;
  if (targetType === "contributor") return CONTRIBUTOR_CRITERIA;
  return SPONSOR_CRITERIA;
}

const fanTarget = {
  target_type: z.enum(FAN_RATING_TARGET_TYPES),
  target_id: SlugSchema,
};

// One rating submission. It must rate every criterion for its target type and
// no other criterion, so a bad client cannot shift the weights.
export const FanRatingSubmissionSchema = z
  .object({
    ...fanTarget,
    ratings: RatingsSchema,
    comment: z.string().max(500).optional(),
  })
  .superRefine((submission, ctx) => {
    const want = criteriaFor(submission.target_type).map((c) => c.id);
    const got = Object.keys(submission.ratings);
    const exact = got.length === want.length && want.every((id) => Object.hasOwn(submission.ratings, id));
    if (!exact) ctx.addIssue({ code: "custom", path: ["ratings"], message: `needs exactly ${want.join(", ")}` });
  });
export type FanRatingSubmission = z.infer<typeof FanRatingSubmissionSchema>;

// The public aggregate for one startup or investor. `weighted_score` is the
// raw weighted mean; `bayesian_score` is the ranking score after shrinkage.
export const FanFavoriteAggregateSchema = z.object({
  ...fanTarget,
  ratings_count: z.number().int().nonnegative(),
  weighted_score: z.number().min(0).max(FAN_RATING_MAX),
  bayesian_score: z.number().min(0).max(FAN_RATING_MAX),
  criteria_averages: z.record(z.string(), z.number().min(0).max(FAN_RATING_MAX)),
  updated_at: z.iso.datetime({ offset: true }),
});
export type FanFavoriteAggregate = z.infer<typeof FanFavoriteAggregateSchema>;
