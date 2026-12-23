// /legallas-app/: the facts the Legallas App page shows, and its store sale switch.
//
// Legallas is the free, open-source legal AI agent project (Colorado-Startups/legallas).
// Legallas App is the desktop app for Mac and Windows, built in private
// Colorado-Startups/legallas-pro (unlock inside Colympus on Mac App Store and Microsoft Store).
// Linux users run the free open-source Apache-2.0 release from GitHub.
// Zero Stripe checkout and zero Flathub listing.
import type { AiHostGroup, HighlightCard, HostArchitecture } from "../../components/colympus/character-app";
import BRAND from "../../../../data/brand/brand.json";

export type CheckoutMode = "closed" | "live";

export interface Checkout {
  mode: CheckoutMode;
}

export const CHECKOUT: Checkout = { mode: "closed" };

export const META_DESCRIPTION =
  "Legallas runs private startup formation, fundraising, and litigation data rooms on $0 Cloudflare Workers. Unlock in Colympus or free.";

export type Os = "mac" | "windows";

export interface Store {
  os: Os;
  computer: string;
  store: string;
  how: string;
  action: string;
  url: string;
}

export const STORES: readonly Store[] = [
  {
    os: "mac",
    computer: "Mac",
    store: "Mac App Store",
    how: "Unlock inside Colympus on the Mac App Store",
    action: "Download on the Mac App Store",
    url: "",
  },
  {
    os: "windows",
    computer: "Windows",
    store: "Microsoft Store",
    how: "Unlock inside Colympus on the Microsoft Store",
    action: "Get it from the Microsoft Store",
    url: "",
  },
];

const STORE_LINK: Record<Os, RegExp> = {
  mac: /^https:\/\/apps\.apple\.com\/([a-z]{2}\/)?app\/([a-z0-9-]+\/)?id\d+(\?mt=12)?$/,
  windows: /^https:\/\/apps\.microsoft\.com\/detail\/[0-9A-Za-z]{12}$/,
};

export const isPlaceholder = (s: Store) => s.url === "";

export function storeProblem(s: Store): string | null {
  if (isPlaceholder(s)) return null;
  return STORE_LINK[s.os].test(s.url)
    ? null
    : `the ${s.store} link is not a ${s.store} listing (strip any query string): ${s.url}`;
}

export const LEGALLAS_REPO_SLUG = "Colorado-Startups/legallas";
export const LEGALLAS_REPO = `https://github.com/${LEGALLAS_REPO_SLUG}`;
export const LEGALLAS_WIKI = `${LEGALLAS_REPO}/wiki`;

/** Legallas's entry from the brand release, word for word (data/brand/brand.json). */
export function legallasBrandEntry() {
  const legallas = BRAND.characters.find((c) => c.repo === LEGALLAS_REPO_SLUG);
  if (!legallas) throw new Error(`/legallas-app/: no brand character with repo ${LEGALLAS_REPO_SLUG} (data/brand/brand.json)`);
  return legallas;
}

export const LEGALLAS_DISCLOSURE = legallasBrandEntry().disclosure;

export const AI_HOST_GROUPS: readonly AiHostGroup[] = [
  {
    id: "open-recommended",
    label: "Open & Recommended",
    tone: "pine",
    hosts: ["Hermes", "OpenCode", "Devin", "Zed", "Goose"],
  },
  {
    id: "desktop-frontier",
    label: "Desktop & Frontier AI",
    tone: "copper",
    hosts: ["Claude", "Gemini", "Copilot"],
  },
  {
    id: "local-open-weight",
    label: "Local Open-Weight",
    tone: "sky",
    hosts: ["open-weight models"],
  },
];

export const AI_APPS = AI_HOST_GROUPS.flatMap((g) => g.hosts);

export const HOST_ARCHITECTURE: HostArchitecture = {
  summary: "Works with Hermes, OpenCode, Devin, and your other AI apps over Remote /mcp on free Cloudflare Workers, D1, and R2.",
  guardrail:
    "China-hosted platforms are excluded by data-sovereignty policy so your legal documents, D1 catalog, and Access policies stay in approved jurisdictions.",
};

export interface Adventure extends HighlightCard {
  name: string;
  focus: string;
}

export const ADVENTURES: readonly Adventure[] = [
  {
    id: "formation",
    badge: "Formation",
    tone: "gold",
    name: "Startup Formation",
    focus: "Initial company agreements, founder equity checklists, and starter folders synced from iCloud Drive, OneDrive, or Google Drive.",
  },
  {
    id: "fundraising",
    badge: "Diligence",
    tone: "copper",
    name: "Fundraising Data Room",
    focus: "Investor-ready diligence folders with control-numbered document indexing and invite-only access for angels and VCs.",
  },
  {
    id: "litigation",
    badge: "Disputes",
    tone: "sky",
    name: "Litigation Data Room",
    focus: "Case timeline views, discovery document indexing, and dual guest-scoped counsel access when a dispute arises.",
  },
];

export interface BuyOption {
  os: Os;
  computer: string;
  how: string;
  store: { href: string; label: string } | null;
}

export interface BuyState {
  mode: CheckoutMode;
  kicker: string;
  pending: string | null;
  note: string;
  options: BuyOption[];
  noindex: boolean;
}

export function buyState(c: Checkout = CHECKOUT, stores: readonly Store[] = STORES): BuyState {
  const problem =
    stores.map(storeProblem).find((p) => p !== null) ??
    (c.mode === "live" && stores.some(isPlaceholder)
      ? `a live sale needs every store link; still a placeholder: ${stores
          .filter(isPlaceholder)
          .map((s) => s.store)
          .join(", ")}`
      : null);
  if (problem) throw new Error(`/legallas-app/: ${problem} (lib/legallas-app/legallas-app.ts)`);

  const live = c.mode === "live";
  const options = stores.map(
    (s): BuyOption => ({
      os: s.os,
      computer: s.computer,
      how: s.how,
      store: live ? { href: s.url, label: s.action } : null,
    }),
  );

  if (c.mode === "closed") {
    return {
      mode: c.mode,
      kicker: "Sales open soon",
      pending: "Sales open soon",
      note: "Legallas is not a standalone app. Unlock Legallas inside Colympus once the Mac App Store and Microsoft Store listings open. Free Apache-2.0 Legallas on GitHub is open today for Linux, Mac, and Windows.",
      options,
      noindex: true,
    };
  }
  return {
    mode: c.mode,
    kicker: "Desktop app",
    pending: null,
    note: "Download Colympus from your store, unlock Legallas inside Colympus, and launch your private data room on your own Cloudflare account.",
    options,
    noindex: false,
  };
}

export const STORE_NOTES = [
  "One unlock per store. Apple handles Mac App Store refunds and shows store pricing; Microsoft handles Microsoft Store refunds and pricing.",
] as const;

export const COMPARE: readonly { row: string; app: string; free: string }[] = [
  { row: "Computers", app: "Mac and Windows", free: "Free open-source Apache-2.0 for Linux, Mac, and Windows" },
  { row: "Install", app: "Unlock inside Colympus via Mac App Store or Microsoft Store", free: "Clone repo and deploy by hand" },
  { row: "Cloudflare edge", app: "Guided free Cloudflare Workers, D1, and R2 setup", free: "Provision D1, R2, and migrations manually" },
  { row: "3 Adventures", app: "Startup Formation, Fundraising Data Room, and Litigation Data Room", free: "Configure room modes and folders manually" },
  { row: "Document sync", app: "Guided iCloud Drive, OneDrive, or Google Drive folder sync", free: "Run sync and ingestion scripts manually" },
  { row: "Remote /mcp", app: "One-click Streamable HTTP /mcp pairing for desktop AI tools", free: "Configure desktop MCP clients manually" },
  { row: "Updates", app: "Every 1.x update via Colympus in your app store", free: "Pull from GitHub" },
  { row: "Availability", app: "Unlock inside Colympus (pricing shown in your app store)", free: "Free (Apache-2.0)" },
];

export const NEEDS: readonly { what: string; why: string }[] = [
  {
    what: "A free Cloudflare account",
    why: "Hosts your private data room Worker, D1 catalog, R2 document storage, and Remote /mcp endpoint at $0",
  },
  {
    what: "Your folder (iCloud Drive, OneDrive, or Google Drive)",
    why: "Keeps your original files in your own folder; approved drafts save back cleanly",
  },
  {
    what: `One desktop AI app (${AI_APPS.join(", ")})`,
    why: "Connects over Remote /mcp to search your room, cite pages, and stage proposals",
  },
];

export const OWN_ACCOUNT = {
  title: "Your documents and data room stay yours",
  note: "Your documents, Cloudflare Workers, D1 catalog, R2 storage, and AI connections stay on your own accounts. Colorado Startups never hosts your room or touches your documents.",
} as const;

export interface InstallStep {
  title: string;
  text: string;
  code?: string;
}

export const INSTALL_STEPS: readonly InstallStep[] = [
  { title: "Get the app", text: "Download Colympus on Mac App Store or Microsoft Store and unlock Legallas inside Colympus." },
  { title: "Pick an Adventure", text: "Choose Startup Formation, Fundraising Data Room, or Litigation Data Room." },
  { title: "Connect Cloudflare", text: "Deploy your Worker, D1 catalog, R2 storage, and Access gate on your own free Cloudflare account." },
  { title: "Link your folder", text: "Select your iCloud Drive, OneDrive, or Google Drive folder to index files privately." },
  { title: "Pair your AI desktop app", text: "Write or copy your room Streamable HTTP /mcp endpoint config.", code: "https://<your-room>.workers.dev/mcp" },
  { title: "Approve & Launch", text: "Review your plan and click Approve before anything runs or deploys." },
];
