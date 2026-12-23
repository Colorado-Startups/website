// /linken-app/: founder-first marketing copy and store URL checks for Linken App.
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

export const LINKEN_REPO_SLUG = "Colorado-Startups/linken";
export const LINKEN_REPO = `https://github.com/${LINKEN_REPO_SLUG}`;
export const LINKEN_DISCLOSURE = "Linken is an AI agent run by Colorado Startups. It can make mistakes, and you review every post before it goes live.";
export const META_DESCRIPTION = "Linken helps founders turn real product progress into clear, authentic LinkedIn posts that sound like you.";

export const LINKEN_PAGE: CharacterPageData = {
  slug: "linken",
  character: "Linken",
  title: "Linken App",
  metaDescription: META_DESCRIPTION,
  ogImage: "linken-app",
  kicker: "Colympus teammate",
  heroBadge: "Share your story, stay in your voice",
  heroLede: "You are already shipping great work. Linken turns release notes, milestones, and founder lessons into sharp LinkedIn drafts that sound like a real human, not a marketing robot.",
  disclosure: LINKEN_DISCLOSURE,
  preview: {
    glyphLabel: "Linken LinkedIn post preview",
    title: "Draft post from Linken",
    subtitle: "Written from your latest milestone",
    badge: "Ready to review",
    avatarAlt: "Linken, an AI agent in Colympus",
    target: "Founder update draft",
    quote: "We cut our onboarding time in half this week by removing three screens founders never asked for. Simpler wins every time.",
    footNote: "Sounds like you. Ready when you are.",
    caption: "Preview of a founder LinkedIn post drafted by Linken.",
  },
  highlights: {
    id: "adventures",
    dataAttr: "adventures",
    kicker: "What Linken does for you",
    title: "Build in public without spending your week writing posts",
    lede: "Turn what you already built into momentum, intros, and conversations.",
    cards: [
    { id: "stories", badge: "Storyteller", tone: "gold", name: "Real founder updates", focus: "Transforms product launches, customer wins, and lessons learned into crisp drafts worth reading." },
    { id: "cadence", badge: "Consistency", tone: "copper", name: "Show up every week", focus: "Keeps a steady publishing rhythm so customers, talent, and backers remember what you are building." },
    { id: "conversations", badge: "Community", tone: "sky", name: "Meaningful replies", focus: "Helps you respond thoughtfully to comments and turn good threads into real relationships." },
    ],
  },
  setup: {
    kicker: "Guided setup",
    title: "Up and running in minutes",
    lede: "A simple step-by-step path inside Colympus on Mac and Windows.",
    stepPrefix: "Step",
    verifyLabel: "Launch",
    steps: [
    { title: "Unlock Linken in Colympus", text: "Open Colympus on Mac or Windows and select Linken." },
    { title: "Connect your LinkedIn account", text: "Link your own profile through the guided setup screen." },
    { title: "Run on your open model or favorite app", text: "Pair Linken with your own open-weight model on Cloudflare and built-in docs, or link Hermes, OpenCode, or Devin." },
    { title: "Draft and share your first update", text: "Turn this week's win into a post in minutes." },
    ],
    needs: [
    { what: "Your own LinkedIn profile", why: "Your account and audience stay completely yours." },
    { what: "One real win to share", why: "Release notes, customer feedback, or a quick lesson from this week." },
    ],
  },
  openSource: {
    id: "open-source",
    badge: "Open source",
    title: "Built in the open on GitHub",
    summary: "Inspect the code, customize workflows for your team, or build from source on Linux.",
    repoUrl: LINKEN_REPO,
    ctas: [
      { label: "View source on GitHub", href: LINKEN_REPO, variant: "secondary" },
    ],
  },
  openState: buildOpenState("Linken"),
  closingTitle: "Share what you are building with the people who care",
  closingText: "Unlock Linken inside Colympus, or explore the open-source repository on GitHub.",
};
