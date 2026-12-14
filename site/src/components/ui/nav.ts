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

// The five primary community hubs (Master Plan 2026-12-10, brand decision 131):
// Startups, Investors, Resources, Events, Community. Kept concise so the
// header stays on one row at 1200 px alongside Search, Your Region, and Slack.
export const NAV: readonly NavItem[] = [
  { href: "/startups/", label: "Startups", also: ["/leaderboard/"] },
  { href: "/investors/", label: "Investors" },
  { href: "/sponsors/", label: "Sponsors", also: ["/sponsor-leaderboard/"] },
  { href: "/mentors/", label: "Mentors" },
  { href: "/resources/", label: "Resources", also: ["/ecosystem-canvas/", "/perks/", GUIDES_INDEX.path] },
  { href: "/events/", label: "Events", also: ["/event-calendar/"] },
  { href: "/map/", label: "Map" },
  { href: "/community/", label: "Community", also: ["/regions/", "/founders/", "/team/", "/get-involved/", "/newsletter/"] },
  { href: "/search/", label: "Search", also: ["/ask/"] },
  { href: "/connect/", label: "Connect your AI", also: ["/ai/"] },
];

/** True when the page at `pathname` sits in this item's section. */
export function isCurrent(item: NavItem, pathname: string): boolean {
  return [item.href, ...(item.also ?? [])].some((prefix) => pathname.startsWith(prefix));
}
