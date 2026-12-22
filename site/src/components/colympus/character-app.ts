export type CharacterTone = "gold" | "copper" | "sky" | "pine";

export interface AiHostGroup {
  id: string;
  label: string;
  tone: "copper" | "sky" | "pine";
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

export interface PricingTier {
  id: string;
  badge: string;
  tone: "gold" | "copper" | "pine";
  featured?: boolean;
  name: string;
  price: string;
  cadence: string;
  highlights: readonly string[];
  ctaLabel: string;
  ctaHref: string;
  ctaVariant: "primary" | "secondary" | "stone";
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
