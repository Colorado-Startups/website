export type CharacterTone = "gold" | "copper" | "sky" | "pine";

export interface PreviewCard {
  glyphLabel: string;
  title: string;
  subtitle: string;
  badge: string;
  avatarAlt: string;
  target: string;
  quote: string;
  footNote: string;
  caption: string;
}

export interface HighlightCard {
  id: string;
  badge: string;
  tone: "gold" | "copper" | "sky";
  name: string;
  focus: string;
  cadence?: string;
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
  needs?: readonly { what: string; why: string }[];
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
  repoUrl: string;
  ctas: readonly OpenSourceCta[];
}

export interface OpenStateSection {
  kicker: string;
  title: string;
  lede: string;
  privacyLine: string;
  openWeightTitle: string;
  openWeightText: string;
  appsTitle: string;
  appsText: string;
  apps: readonly string[];
}

export interface CharacterPageData {
  slug: string;
  character: string;
  title: string;
  metaDescription: string;
  ogImage: string;
  kicker: string;
  heroBadge: string;
  heroLede: string;
  disclosure: string;
  preview: PreviewCard;
  highlights: HighlightsSection;
  setup: SetupSection;
  openSource: OpenSourceSection;
  openState: OpenStateSection;
  closingTitle: string;
  closingText: string;
}
