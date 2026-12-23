// /calendriel-app/: founder-first marketing copy and store URL checks for Calendriel App.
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

export const CALENDRIEL_REPO_SLUG = "Colorado-Startups/calendriel";
export const CALENDRIEL_REPO = `https://github.com/${CALENDRIEL_REPO_SLUG}`;
export const CALENDRIEL_DISCLOSURE = "Calendriel is an open-source AI agent project from Colorado Startups. It can make mistakes, and a person reviews its updates.";
export const META_DESCRIPTION = "Calendriel brings your community's startup events into one clean calendar that founders actually subscribe to and use.";

export const CALENDRIEL_PAGE: CharacterPageData = {
  slug: "calendriel",
  character: "Calendriel",
  title: "Calendriel App",
  metaDescription: META_DESCRIPTION,
  ogImage: "calendriel-app",
  kicker: "Colympus teammate",
  heroBadge: "Every local event, one calendar",
  heroLede: "Founders should never miss a great meetup because it lived on a random newsletter or buried chat thread. Calendriel keeps your community calendar fresh and easy to share.",
  disclosure: CALENDRIEL_DISCLOSURE,
  preview: {
    glyphLabel: "Calendriel event card preview",
    title: "This week in your community",
    subtitle: "Ready for your calendar page",
    badge: "Published preview",
    avatarAlt: "Calendriel, an AI agent in Colympus",
    target: "Boulder Founder Coffee & Demo Morning",
    quote: "Thursday, 8:30 AM MT at downtown Boulder. Open demos for early-stage builders, coffee provided, no pitch decks required.",
    footNote: "Ready to subscribe, share, or export to any calendar.",
    caption: "Preview of a community event listing organized by Calendriel.",
  },
  highlights: {
    id: "capabilities",
    dataAttr: "capabilities",
    kicker: "What Calendriel does for you",
    title: "Turn scattered event links into a thriving local calendar",
    lede: "Give every founder in your region one reliable place to see what is happening this week.",
    cards: [
    { id: "curate", badge: "Events", tone: "gold", name: "One clean feed", focus: "Collects public events from community organizers and sorts out duplicates and off-topic noise." },
    { id: "subscribe", badge: "Calendars", tone: "copper", name: "Easy subscriptions", focus: "Lets founders add your calendar to Apple, Google, or Outlook in one click." },
    { id: "regions", badge: "Local", tone: "sky", name: "Built for real cities", focus: "Organizes meetups by region and time zone so founders find rooms close to home." },
    { id: "share", badge: "Reach", tone: "gold", name: "Ready for AI search", focus: "Helps both people and the AI apps founders use discover your events effortlessly." },
    ],
  },
  setup: {
    kicker: "Guided setup",
    title: "Up and running in minutes",
    lede: "A simple step-by-step path inside Colympus on Mac and Windows.",
    stepPrefix: "Step",
    verifyLabel: "Launch",
    steps: [
    { title: "Unlock Calendriel in Colympus", text: "Open Colympus on Mac or Windows and pick Calendriel to get started." },
    { title: "Pick your cities and topics", text: "List the official event pages and organizers you want your calendar to follow." },
    { title: "Launch your calendar on Cloudflare", text: "Run it with your own open-weight model and built-in docs, or connect Hermes, OpenCode, or Devin." },
    { title: "Share your live calendar link", text: "Drop it into Slack, newsletters, and your community site." },
    ],
    needs: [
    { what: "A list of public organizer links", why: "Start with the meetups and venues your community already loves." },
    { what: "Your own Cloudflare account", why: "Run your calendar directly under your own roof." },
    ],
  },
  openSource: {
    id: "open-source",
    badge: "Open source",
    title: "Built in the open on GitHub",
    summary: "Inspect the code, customize workflows for your team, or build from source on Linux.",
    repoUrl: CALENDRIEL_REPO,
    ctas: [
      { label: "View source on GitHub", href: CALENDRIEL_REPO, variant: "secondary" },
    ],
  },
  openState: buildOpenState("Calendriel"),
  closingTitle: "Put your community on the calendar",
  closingText: "Unlock Calendriel inside Colympus, or inspect the open-source code on GitHub.",
};
