import type {
  CHARACTER_NPC_SCHEMA_ID,
  CHARACTER_NPC_SCHEMA_VERSION,
} from "./character-npc-contract";
import type { NpcPropId } from "./npc-props";

export type CharacterTone = "gold" | "copper" | "sky" | "pine";

export interface CharacterNpcConfig {
  schema?: typeof CHARACTER_NPC_SCHEMA_ID;
  version?: typeof CHARACTER_NPC_SCHEMA_VERSION;
  title: string;
  modelUrl: string;
  posterSrc: string;
  posterStyle?: "cutout" | "medallion";
  dialogAvatarSrc?: string;
  dialogAvatarAlt: string;
  questTitle: string;
  questBadge?: string;
  questTask: string;
  questWhy: string;
  questReward: string;
  ctaHref?: string;
  ctaLabel?: string;
  plateHint?: string;
  disclosure?: string;
  prop?: NpcPropId;
  baseYaw?: number;
  cameraY?: number;
  cameraZ?: number;
}

export interface AiHostGroup {
  id: string;
  label: string;
  tone: "copper" | "sky" | "pine" | "gold" | "fire";
  hosts: readonly string[];
}

export interface HostArchitecture {
  summary: string;
  guardrail: string;
}

export interface HighlightCard {
  id: string;
  badge: string;
  tone: "gold" | "copper" | "sky";
  name: string;
  focus: string;
  cadence?: string;
}

export interface ApprovalPreview {
  glyphLabel: string;
  title: string;
  subtitle: string;
  badge: string;
  avatarAlt: string;
  target: string;
  quote: string;
  guard: string;
  cancelLabel: string;
  actionLabel: string;
  caption: string;
}

export interface TrustSection {
  headline: string;
  ownAccount: { title: string; note: string };
  badgeLabel: string;
  flowLabel: string;
  steps: readonly [
    { label: string; text: string },
    { label: string; text: string },
    { label: string; text: string },
  ];
  privacyNote?: string;
}

export interface HighlightsSection {
  id: string;
  dataAttr: "adventures" | "capabilities" | "pillars";
  kicker: string;
  title: string;
  lede: string;
  cards: readonly HighlightCard[];
}

export interface SetupSection {
  kicker: string;
  title: string;
  lede: string;
  stepPrefix: string;
  verifyLabel: string;
  steps: readonly { title: string; text: string; code?: string }[];
  renewalNote?: string;
  needs: readonly { what: string; why: string }[];
}

export interface OpenSourceCta {
  label: string;
  href: string;
  variant: "secondary" | "quiet";
}

export interface OpenSourceSection {
  id: "free" | "open-source";
  badge: string;
  title: string;
  summary: string;
  ctas: readonly OpenSourceCta[];
  steps?: readonly { title: string; text: string; code?: string }[];
  note?: string;
}

export interface StoreBuyOption {
  os: "mac" | "windows";
  computer: string;
  how: string;
  store: { href: string; label: string } | null;
  comingSoon?: string | null;
}

export interface CharacterBuyState {
  mode: "closed" | "live";
  kicker: string;
  pending: string | null;
  note: string;
  options: StoreBuyOption[];
  noindex: boolean;
}
