// The header's primary nav (SiteHeader.astro), kept apart from the markup so
// test/dom/header/nav-items.test.ts can check the list and the current-page
// test without a build. "Startup Resources" opens the Ecosystem Canvas, whose
// URL stays put because Communitas links its stage anchors (decisions 33c and
// 46). The guides answer questions from the same directory, so a guide page
// marks Startup Resources as current (card #150).
import { GUIDES_INDEX } from "../../lib/guides/guides";

export interface NavItem {
  href: string;
  label: string;
  /** Other sections that belong to this item, so their pages mark it current. */
  also?: readonly string[];
}

export interface NavGroup {
  id: string;
  label: string;
  items: readonly NavItem[];
}

export type TopNavEntry = NavItem | NavGroup;

export function isNavGroup(entry: TopNavEntry): entry is NavGroup {
  return "items" in entry;
}

// Five clean top-level navigation slots keeping every contract link inside
// <nav id="site-nav" aria-label="Main"> via accessible native <details> menus.
// Colympus lives in the single primary gold CTA beside the utilities.
export const NAV_ITEMS: readonly TopNavEntry[] = [
  {
    id: "regions",
    label: "Regions",
    items: [
      { href: "/regions/", label: "Regions" },
      { href: "/map/", label: "Map" },
    ],
  },
  {
    id: "leaderboards",
    label: "Leaderboards",
    items: [
      { href: "/leaderboards/", label: "All Leaderboards" },
      { href: "/startups/", label: "Startups", also: ["/leaderboard/"] },
      { href: "/investors/", label: "Investment Firms" },
      { href: "/angel-investors/", label: "Angel Investors" },
      { href: "/sponsors/", label: "Sponsors", also: ["/sponsor-leaderboard/"] },
      { href: "/mentors/", label: "Mentors" },
      { href: "/economic-development/", label: "Economic Dev & SBDC" },
      { href: "/contributors/", label: "Contributors" },
    ],
  },
  {
    id: "resources",
    label: "Resources",
    items: [
      { href: "/resources/", label: "Resources", also: ["/ecosystem-canvas/"] },
      { href: "/perks/", label: "Perks" },
      { href: "/startup-credits/", label: "Credits" },
      { href: GUIDES_INDEX.path, label: "Guides" },
    ],
  },
  { href: "/events/", label: "Events", also: ["/event-calendar/"] },
  {
    id: "community",
    label: "Community",
    items: [
      { href: "/community/", label: "Community", also: ["/newsletter/"] },
      { href: "/founders/", label: "Founders Guild" },
      { href: "/links/", label: "Slack & LinkedIn" },
      { href: "/contribute/", label: "Contribute" },
      { href: "/get-involved/", label: "Get involved" },
      { href: "/team/", label: "Team" },
      { href: "/search/", label: "Search", also: ["/ask/"] },
      { href: "/connect/", label: "Connect your AI", also: ["/ai/"] },
      { href: "/agents/", label: "Hero Agents" },
    ],
  },
];

// Flat list of the ten contract items retained for compatibility and tests.
export const NAV: readonly NavItem[] = [
  { href: "/startups/", label: "Startups", also: ["/leaderboard/"] },
  { href: "/investors/", label: "Investors" },
  { href: "/sponsors/", label: "Sponsors", also: ["/sponsor-leaderboard/"] },
  { href: "/mentors/", label: "Mentors" },
  { href: "/resources/", label: "Resources", also: ["/ecosystem-canvas/", "/perks/", "/startup-credits/", GUIDES_INDEX.path] },
  { href: "/events/", label: "Events", also: ["/event-calendar/"] },
  { href: "/map/", label: "Map" },
  { href: "/community/", label: "Community", also: ["/regions/", "/founders/", "/team/", "/get-involved/", "/newsletter/", "/links/"] },
  { href: "/search/", label: "Search", also: ["/ask/"] },
  { href: "/connect/", label: "Connect your AI", also: ["/ai/"] },
];

/** True when the page at `pathname` sits in this item's section. */
export function isCurrent(item: NavItem, pathname: string): boolean {
  return [item.href, ...(item.also ?? [])].some((prefix) => pathname.startsWith(prefix));
}

/** True when any link inside a top-level entry matches `pathname`. */
export function isEntryCurrent(entry: TopNavEntry, pathname: string): boolean {
  return isNavGroup(entry) ? entry.items.some((item) => isCurrent(item, pathname)) : isCurrent(entry, pathname);
}
