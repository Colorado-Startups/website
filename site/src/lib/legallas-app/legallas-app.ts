// /legallas-app/: founder-first marketing copy and store URL checks for Legallas App.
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

export const LEGALLAS_REPO_SLUG = "Colorado-Startups/legallas";
export const LEGALLAS_REPO = `https://github.com/${LEGALLAS_REPO_SLUG}`;
export const LEGALLAS_DISCLOSURE = "Legallas is an AI agent run by Colorado Startups. It is not a lawyer or law firm, does not give legal advice, and can make mistakes.";
export const META_DESCRIPTION = "Legallas helps founders organize formation docs, fundraising folders, and contract reviews in one calm, private workspace.";

export const LEGALLAS_PAGE: CharacterPageData = {
  slug: "legallas",
  character: "Legallas",
  title: "Legallas App",
  metaDescription: META_DESCRIPTION,
  ogImage: "legallas-app",
  kicker: "Colympus teammate",
  heroBadge: "Calm, organized startup paperwork",
  heroLede: "Stop scrambling for the latest signed NDA or cap table folder before a big call. Legallas keeps your company docs tidy, flags terms worth reading closely, and helps you show up prepared for your lawyer.",
  disclosure: LEGALLAS_DISCLOSURE,
  preview: {
    glyphLabel: "Legallas contract checklist preview",
    title: "Contract review notes",
    subtitle: "Organized for you and your counsel",
    badge: "Draft checklist",
    avatarAlt: "Legallas, an AI agent in Colympus",
    target: "Vendor agreement summary",
    quote: "Three items to double-check before signing: auto-renewal notice window (60 days), IP ownership wording, and data-deletion timing on exit.",
    footNote: "Prep notes only. Always confirm legal decisions with qualified counsel.",
    caption: "Preview of a contract review checklist prepared by Legallas.",
  },
  highlights: {
    id: "adventures",
    dataAttr: "adventures",
    kicker: "What Legallas does for you",
    title: "Walk into every deal room organized and clear-headed",
    lede: "Turn messy folders and dense PDFs into plain-English checklists you can review in minutes.",
    cards: [
    { id: "formation", badge: "Formation", tone: "gold", name: "Clean day-one folder", focus: "Keep incorporation records, bylaws, and agreements structured cleanly from your first sprint." },
    { id: "fundraising", badge: "Fundraising", tone: "copper", name: "Investor-ready rooms", focus: "Organize diligence docs in one calm place so nothing stalls when momentum picks up." },
    { id: "contracts", badge: "Contracts", tone: "sky", name: "Plain-English flags", focus: "Highlight unusual renewal, liability, or IP terms so you ask sharper questions." },
    { id: "licenses", badge: "Open Source", tone: "gold", name: "Dependency clarity", focus: "Spot open-source license obligations before shipping a new release." },
    ],
  },
  setup: {
    kicker: "Guided setup",
    title: "Up and running in minutes",
    lede: "A simple step-by-step path inside Colympus on Mac and Windows.",
    stepPrefix: "Step",
    verifyLabel: "Launch",
    steps: [
    { title: "Unlock Legallas in Colympus", text: "Open Colympus on Mac or Windows and pick Legallas." },
    { title: "Create your private room", text: "Keep your company paperwork stored inside your own workspace." },
    { title: "Connect your model or favorite app", text: "Use your own open-weight model on Cloudflare with built-in docs, or link Hermes, OpenCode, or Devin." },
    { title: "Prep faster for counsel", text: "Turn rough questions and PDFs into crisp summaries for your attorney." },
    ],
    needs: [
    { what: "A private place for company docs", why: "Your files stay in your own account." },
    { what: "Qualified legal counsel for decisions", why: "Legallas helps you prepare faster, not replace a lawyer." },
    ],
  },
  openSource: {
    id: "open-source",
    badge: "Open source",
    title: "Built in the open on GitHub",
    summary: "Inspect the code, customize workflows for your team, or build from source on Linux.",
    repoUrl: LEGALLAS_REPO,
    ctas: [
      { label: "View source on GitHub", href: LEGALLAS_REPO, variant: "secondary" },
    ],
  },
  openState: buildOpenState("Legallas"),
  closingTitle: "Keep every agreement ready when it counts",
  closingText: "Unlock Legallas inside Colympus, or inspect the open-source repository on GitHub.",
};
