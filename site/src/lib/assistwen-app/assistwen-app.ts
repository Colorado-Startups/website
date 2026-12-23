// /assistwen-app/: founder-first marketing copy and store URL checks for Assistwen App.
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

export const ASSISTWEN_REPO_SLUG = "Colorado-Startups/assistwen";
export const ASSISTWEN_REPO = `https://github.com/${ASSISTWEN_REPO_SLUG}`;
export const ASSISTWEN_DISCLOSURE = "Assistwen is an AI agent run by Colorado Startups. It can make mistakes, and you review its drafts before sending.";
export const META_DESCRIPTION = "Assistwen helps founders clear their inbox, protect focus blocks, and stay on top of follow-ups with your own open-weight model on Cloudflare.";

export const ASSISTWEN_PAGE: CharacterPageData = {
  slug: "assistwen",
  character: "Assistwen",
  title: "Assistwen App",
  metaDescription: META_DESCRIPTION,
  ogImage: "assistwen-app",
  kicker: "Colympus teammate",
  heroBadge: "Clear inbox, calmer week",
  heroLede: "Spend your mornings building, not digging out of email. Assistwen drafts crisp replies, guards your calendar, and keeps your files organized so nothing slips.",
  disclosure: ASSISTWEN_DISCLOSURE,
  preview: {
    glyphLabel: "Assistwen founder brief preview",
    title: "Morning brief from Assistwen",
    subtitle: "Prepared inside your own workspace",
    badge: "Ready to send",
    avatarAlt: "Assistwen, an AI agent in Colympus",
    target: "Draft reply to advisor intro",
    quote: "Thanks for the warm intro! Tuesday at 10am MT or Thursday afternoon both work for a 20-minute chat. Here is our one-page overview ahead of time.",
    footNote: "Drafted in your voice. You decide what sends.",
    caption: "Preview of a drafted founder reply prepared by Assistwen.",
  },
  highlights: {
    id: "capabilities",
    dataAttr: "capabilities",
    kicker: "What Assistwen does for you",
    title: "Your week back, without hiring a full-time chief of staff",
    lede: "Hand off the daily coordination that pulls you out of deep work.",
    cards: [
    { id: "inbox", badge: "Inbox", tone: "gold", name: "Zero-clutter inbox", focus: "Groups urgent founder threads, summarizes long chains, and drafts replies that sound like you." },
    { id: "calendar", badge: "Calendar", tone: "copper", name: "Protected build blocks", focus: "Spots meeting pileups early, suggests smarter slots, and keeps mornings open for product work." },
    { id: "drive", badge: "Files", tone: "sky", name: "Organized workspace", focus: "Keeps pitch decks, notes, and follow-up docs named cleanly and easy to pull up before any call." },
    { id: "followups", badge: "Follow-ups", tone: "gold", name: "Nothing falls through", focus: "Tracks promises you made in email and nudges you gently before a thread goes cold." },
    ],
  },
  setup: {
    kicker: "Guided setup",
    title: "Up and running in minutes",
    lede: "A simple step-by-step path inside Colympus on Mac and Windows.",
    stepPrefix: "Step",
    verifyLabel: "Launch",
    steps: [
    { title: "Unlock Assistwen in Colympus", text: "Open Colympus on Mac or Windows, pick Assistwen, and launch your setup." },
    { title: "Connect your workspace", text: "Sign in with your own email and calendar accounts in the guided screen." },
    { title: "Spin up your model or connect your app", text: "Start on your own open-weight model on Cloudflare with built-in docs, or link Hermes, OpenCode, or Devin." },
    { title: "Review your first morning brief", text: "Ask Assistwen for today's top threads and focus plan." },
    ],
    needs: [
    { what: "A Colympus account or open-source checkout", why: "Unlock inside Colympus on Mac and Windows, or run the open-source repo yourself." },
    { what: "Your own email and calendar account", why: "Your messages and calendar stay yours." },
    ],
  },
  openSource: {
    id: "open-source",
    badge: "Open source",
    title: "Built in the open on GitHub",
    summary: "Inspect the code, customize workflows for your team, or build from source on Linux.",
    repoUrl: ASSISTWEN_REPO,
    ctas: [
      { label: "View source on GitHub", href: ASSISTWEN_REPO, variant: "secondary" },
    ],
  },
  openState: buildOpenState("Assistwen"),
  closingTitle: "Reclaim your mornings",
  closingText: "Unlock Assistwen inside Colympus, or explore the open-source repository on GitHub.",
};
