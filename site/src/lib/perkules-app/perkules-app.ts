// /perkules-app/: founder-first marketing copy and store URL checks for Perkules App.
// Pricing lives on /colympus/ and the app stores, never on character sheets.
import type { CharacterPageData } from "../../components/colympus/character-app";
import { buildOpenState, STORE_URL_PATTERNS } from "../colympus/open-state";

export type CheckoutMode = "closed" | "live";
export type Os = "mac" | "windows";

export interface Checkout {
  mode: CheckoutMode;
}

export interface Store {
  os: Os;
  computer: string;
  store: string;
  action: string;
  url: string;
}

export const CHECKOUT: Checkout = { mode: "closed" };

export const STORES: readonly Store[] = [
  {
    os: "mac",
    computer: "Mac",
    store: "Mac App Store",
    action: "Download on the Mac App Store",
    url: "",
  },
  {
    os: "windows",
    computer: "Windows",
    store: "Microsoft Store",
    action: "Get it from the Microsoft Store",
    url: "",
  },
];

export const isPlaceholder = (s: Store) => s.url === "";

export function storeProblem(s: Store): string | null {
  if (isPlaceholder(s)) return null;
  return STORE_URL_PATTERNS[s.os].test(s.url)
    ? null
    : `the ${s.store} link is not a valid ${s.store} listing: ${s.url}`;
}

export const PERKULES_REPO_SLUG = "Colorado-Startups/perkules";
export const PERKULES_REPO = `https://github.com/${PERKULES_REPO_SLUG}`;
export const PERKULES_DISCLOSURE = "Perkules is an open-source AI agent project from Colorado Startups. It can make mistakes, and terms change often.";
export const META_DESCRIPTION = "Perkules helps communities launch a clean, verified startup perks hub so founders stretch their runway and skip hidden traps.";

export const PERKULES_PAGE: CharacterPageData = {
  slug: "perkules",
  character: "Perkules",
  title: "Perkules App",
  metaDescription: META_DESCRIPTION,
  ogImage: "perkules-app",
  kicker: "Colympus teammate",
  heroBadge: "Stretch every dollar of runway",
  heroLede: "Startup credit programs save founders tens of thousands of dollars, if you can tell the real deals apart from the fine-print traps. Perkules helps you launch a trustworthy perks hub for your community.",
  disclosure: PERKULES_DISCLOSURE,
  preview: {
    glyphLabel: "Perkules perks guide preview",
    title: "Verified perk highlight",
    subtitle: "Ready for your founders hub",
    badge: "Checked terms",
    avatarAlt: "Perkules, an AI agent in Colympus",
    target: "Cloud credits snapshot",
    quote: "Clear eligibility rules, direct link to the official program page, and a plain note on what happens when the free credit period ends.",
    footNote: "First-party links only. Always confirm current terms with the provider.",
    caption: "Preview of a verified startup perk summary created by Perkules.",
  },
  highlights: {
    id: "capabilities",
    dataAttr: "capabilities",
    kicker: "What Perkules does for you",
    title: "Give founders real credits without the guesswork",
    lede: "Cut through expired promo codes and surprise billing cliffs.",
    cards: [
    { id: "catalog", badge: "Catalog", tone: "gold", name: "Topic-first perks hub", focus: "Organizes cloud, AI, legal, and banking offers by founder stage so teams find what fits fast." },
    { id: "traps", badge: "Clarity", tone: "copper", name: "Spots the fine print", focus: "Highlights expiration dates, card requirements, and renewal terms in plain English." },
    { id: "private", badge: "Members", tone: "sky", name: "Private partner codes", focus: "Shares public listings openly while keeping exclusive member codes inside your own space." },
    { id: "fresh", badge: "Freshness", tone: "gold", name: "Stays up to date", focus: "Flags stale links and changed program pages before founders waste an application." },
    ],
  },
  setup: {
    kicker: "Guided setup",
    title: "Up and running in minutes",
    lede: "A simple step-by-step path inside Colympus on Mac and Windows.",
    stepPrefix: "Step",
    verifyLabel: "Launch",
    steps: [
    { title: "Unlock Perkules in Colympus", text: "Open Colympus on Mac or Windows and select Perkules." },
    { title: "Pick your perk categories", text: "Start with the cloud, dev, and ops programs your founders ask about most." },
    { title: "Launch with your AI setup", text: "Run on your own open-weight model on Cloudflare with built-in docs, or link Hermes, OpenCode, or Devin." },
    { title: "Share your perks hub", text: "Give every founder in your community a real head start on runway." },
    ],
    needs: [
    { what: "Official program links", why: "Point straight to first-party offer pages." },
    { what: "Your own Cloudflare account", why: "Host your perks hub directly under your brand." },
    ],
  },
  openSource: {
    id: "open-source",
    badge: "Open source",
    title: "Built in the open on GitHub",
    summary: "Inspect the code, customize workflows for your team, or build from source on Linux.",
    repoUrl: PERKULES_REPO,
    ctas: [
      { label: "View source on GitHub", href: PERKULES_REPO, variant: "secondary" },
    ],
  },
  openState: buildOpenState("Perkules"),
  closingTitle: "Help your founders keep more runway",
  closingText: "Unlock Perkules inside Colympus, or explore the open-source repository on GitHub.",
};
