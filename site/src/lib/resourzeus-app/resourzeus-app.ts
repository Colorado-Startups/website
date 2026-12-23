// /resourzeus-app/: founder-first marketing copy and store URL checks for Resourzeus App.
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

export const RESOURZEUS_REPO_SLUG = "Colorado-Startups/resourzeus";
export const RESOURZEUS_REPO = `https://github.com/${RESOURZEUS_REPO_SLUG}`;
export const RESOURZEUS_DISCLOSURE = "Resourzeus is an AI agent run by Colorado Startups. It can make mistakes, and people review community submissions.";
export const META_DESCRIPTION = "Resourzeus helps communities turn scattered spreadsheets into a fast, searchable resource directory built for founders.";

export const RESOURZEUS_PAGE: CharacterPageData = {
  slug: "resourzeus",
  character: "Resourzeus",
  title: "Resourzeus App",
  metaDescription: META_DESCRIPTION,
  ogImage: "resourzeus-app",
  kicker: "Colympus teammate",
  heroBadge: "Turn spreadsheets into a living map",
  heroLede: "Every startup ecosystem starts with a messy Google Sheet of grants, accelerators, labs, and mentors. Resourzeus transforms that list into a fast, searchable directory founders actually love exploring.",
  disclosure: RESOURZEUS_DISCLOSURE,
  preview: {
    glyphLabel: "Resourzeus directory preview",
    title: "Searchable ecosystem directory",
    subtitle: "Organized by stage and city",
    badge: "Always current",
    avatarAlt: "Resourzeus, an AI agent in Colympus",
    target: "Founder resource card",
    quote: "Hardware prototyping lab in Golden. Stage: idea to seed. Direct official link, verified category, and plain summary written for builders.",
    footNote: "Simple to browse. Easy for your team to maintain.",
    caption: "Preview of a community resource card managed by Resourzeus.",
  },
  highlights: {
    id: "capabilities",
    dataAttr: "capabilities",
    kicker: "What Resourzeus does for you",
    title: "Help every founder find the right door in seconds",
    lede: "Replace dead links and giant tabs with a directory built for real decisions.",
    cards: [
    { id: "map", badge: "Discovery", tone: "gold", name: "Built for real places", focus: "Filter resources by city, stage, and topic so founders find help right down the road." },
    { id: "quality", badge: "Trust", tone: "copper", name: "Clean, verified cards", focus: "Catches broken links and messy descriptions before they frustrate a newcomer." },
    { id: "search", badge: "Speed", tone: "sky", name: "Instant search", focus: "Lets founders and their AI apps pull exact answers from your curated ecosystem data." },
    { id: "community", badge: "Growth", tone: "gold", name: "Easy suggestions", focus: "Give your community a clean way to suggest new programs without breaking your layout." },
    ],
  },
  setup: {
    kicker: "Guided setup",
    title: "Up and running in minutes",
    lede: "A simple step-by-step path inside Colympus on Mac and Windows.",
    stepPrefix: "Step",
    verifyLabel: "Launch",
    steps: [
    { title: "Unlock Resourzeus in Colympus", text: "Open Colympus on Mac or Windows and pick Resourzeus." },
    { title: "Bring your starter list", text: "Import your existing resources or start from a clean regional template." },
    { title: "Connect your AI setup", text: "Run your own open-weight model on Cloudflare with built-in docs, or pair Hermes, OpenCode, or Devin." },
    { title: "Publish for your founders", text: "Share your directory link and invite community suggestions." },
    ],
    needs: [
    { what: "A starting list of resources", why: "Even 20 verified local programs makes a huge difference on day one." },
    { what: "Your own Cloudflare account", why: "Keep full ownership of your site and data." },
    ],
  },
  openSource: {
    id: "open-source",
    badge: "Open source",
    title: "Built in the open on GitHub",
    summary: "Inspect the code, customize workflows for your team, or build from source on Linux.",
    repoUrl: RESOURZEUS_REPO,
    ctas: [
      { label: "View source on GitHub", href: RESOURZEUS_REPO, variant: "secondary" },
    ],
  },
  openState: buildOpenState("Resourzeus"),
  closingTitle: "Put every great resource within reach",
  closingText: "Unlock Resourzeus inside Colympus, or check out the open-source repository on GitHub.",
};
