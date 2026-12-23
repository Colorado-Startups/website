// /guildalf-app/: founder-first marketing copy and store URL checks for Guildalf App.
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

export const GUILDALF_REPO_SLUG = "Colorado-Startups/guildalf";
export const GUILDALF_REPO = `https://github.com/${GUILDALF_REPO_SLUG}`;
export const GUILDALF_DISCLOSURE = "Guildalf is an AI agent run by Colorado Startups. It can make mistakes, and people moderate the community.";
export const META_DESCRIPTION = "Guildalf helps founders launch welcoming, high-signal community forums and member onboarding without drowning moderators in busywork.";

export const GUILDALF_PAGE: CharacterPageData = {
  slug: "guildalf",
  character: "Guildalf",
  title: "Guildalf App",
  metaDescription: META_DESCRIPTION,
  ogImage: "guildalf-app",
  kicker: "Colympus teammate",
  heroBadge: "High-signal founder communities",
  heroLede: "Great communities feel warm from the first hello and stay focused as they grow. Guildalf helps you launch a founder forum, welcome newcomers, and keep great conversations easy to find.",
  disclosure: GUILDALF_DISCLOSURE,
  preview: {
    glyphLabel: "Guildalf welcome message preview",
    title: "Welcome to the Founders Guild",
    subtitle: "Prepared for your community space",
    badge: "Draft welcome",
    avatarAlt: "Guildalf, an AI agent in Colympus",
    target: "New founder intro prompt",
    quote: "Welcome! Drop a quick line on what you are building, which Colorado city you call home, and one hurdle someone here could help you unblock this week.",
    footNote: "Human moderators always lead your community.",
    caption: "Preview of a newcomer welcome prompt drafted by Guildalf.",
  },
  highlights: {
    id: "capabilities",
    dataAttr: "capabilities",
    kicker: "What Guildalf does for you",
    title: "Build a community founders love returning to",
    lede: "Keep onboarding warm, conversations organized, and moderators focused on people.",
    cards: [
    { id: "welcome", badge: "Onboarding", tone: "gold", name: "Warm first hello", focus: "Guides new founders through their first intro and points them straight to the channels that fit." },
    { id: "forum", badge: "Forum", tone: "copper", name: "Searchable wisdom", focus: "Turns great answers into lasting threads so founders stop losing gold in noisy chat scrollback." },
    { id: "recognition", badge: "Karma", tone: "sky", name: "Celebrate helpers", focus: "Highlights the founders and mentors who consistently show up and lift others up." },
    { id: "moderation", badge: "Care", tone: "gold", name: "Moderators in control", focus: "Surfaces what needs human attention so your team keeps the culture strong." },
    ],
  },
  setup: {
    kicker: "Guided setup",
    title: "Up and running in minutes",
    lede: "A simple step-by-step path inside Colympus on Mac and Windows.",
    stepPrefix: "Step",
    verifyLabel: "Launch",
    steps: [
    { title: "Unlock Guildalf in Colympus", text: "Open Colympus on Mac or Windows and choose Guildalf." },
    { title: "Set up your community home", text: "Choose your spaces, welcome flow, and guidelines in plain English." },
    { title: "Connect your AI setup", text: "Pair Guildalf with your own open-weight model on Cloudflare and built-in docs, or link Hermes, OpenCode, or Devin." },
    { title: "Invite your founding members", text: "Open the doors to your first cohort and keep conversations flowing." },
    ],
    needs: [
    { what: "A clear community purpose", why: "Know who your guild is for and what founders gain by joining." },
    { what: "A human moderator team", why: "AI helps organize, and real people set the tone." },
    ],
  },
  openSource: {
    id: "open-source",
    badge: "Open source",
    title: "Built in the open on GitHub",
    summary: "Inspect the code, customize workflows for your team, or build from source on Linux.",
    repoUrl: GUILDALF_REPO,
    ctas: [
      { label: "View source on GitHub", href: GUILDALF_REPO, variant: "secondary" },
    ],
  },
  openState: buildOpenState("Guildalf"),
  closingTitle: "Launch a founder community that lasts",
  closingText: "Unlock Guildalf inside Colympus, or explore the open-source repository on GitHub.",
};
