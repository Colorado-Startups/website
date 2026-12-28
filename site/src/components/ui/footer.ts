// Single source of truth for SiteFooter.astro links and social channels.
// Keeps the four doormat columns balanced, aligns naming with nav.ts and page
// titles, and separates official channels and legal links from main routing.
import { WAYS_IN } from "@cs/shared";

import { GUIDES_INDEX } from "../../lib/guides/guides";
import { GITHUB_ORG } from "../hall/org";

export interface FooterLink {
  label: string;
  href: string;
  track?: "slack";
}

export interface FooterGroup {
  id: string;
  label: string;
  ariaLabel: string;
  links: readonly FooterLink[];
}

export interface FooterSocialLink {
  id: "linkedin-group" | "linkedin-page" | "github";
  label: string;
  href: string;
  icon: "linkedin" | "github";
  track?: "linkedin-group";
}

// Official external channels matching Organization.sameAs in hall/org.ts.
export const FOOTER_SOCIAL: readonly FooterSocialLink[] = [
  {
    id: "linkedin-group",
    label: "LinkedIn Group",
    href: WAYS_IN["linkedin-group"],
    icon: "linkedin",
    track: "linkedin-group",
  },
  {
    id: "linkedin-page",
    label: "LinkedIn Page",
    href: WAYS_IN["linkedin-page"],
    icon: "linkedin",
  },
  {
    id: "github",
    label: "GitHub",
    href: GITHUB_ORG,
    icon: "github",
  },
];

// Four balanced columns (7 / 7 / 8 / 6). Every path is canonical and
// non-redirecting.
export const FOOTER_GROUPS: readonly FooterGroup[] = [
  {
    id: "community",
    label: "Community",
    ariaLabel: "Community",
    links: [
      { label: "Community", href: "/community/" },
      { label: "Join Slack", href: WAYS_IN.slack, track: "slack" },
      { label: "Founders Guild", href: "/founders/" },
      { label: "Events", href: WAYS_IN.events },
      { label: "Newsletter", href: WAYS_IN.newsletter },
      { label: "Get involved", href: "/get-involved/" },
      { label: "Contribute", href: "/contribute/" },
    ],
  },
  {
    id: "explore",
    label: "Explore",
    ariaLabel: "Explore",
    links: [
      { label: "All Leaderboards", href: "/leaderboards/" },
      { label: "Startups", href: "/startups/" },
      { label: "Investors", href: "/investors/" },
      { label: "Angels", href: "/angel-investors/" },
      { label: "Regions", href: "/regions/" },
      { label: "3D Map", href: "/map/" },
      { label: "Search", href: "/search/" },
    ],
  },
  {
    id: "resources",
    label: "Resources",
    ariaLabel: "Resources",
    links: [
      { label: "Startup Resources", href: WAYS_IN.canvas },
      { label: "Guides", href: GUIDES_INDEX.path },
      { label: "Startup Perks", href: "/perks/" },
      { label: "Startup Credits", href: "/startup-credits/" },
      { label: "Connect your AI", href: "/connect/" },
      { label: "Colympus", href: "/colympus/" },
      { label: "Colympus App Guide", href: "/colympus/app/" },
      { label: "Open Data & APIs", href: "/data/" },
    ],
  },
  {
    id: "about",
    label: "About",
    ariaLabel: "About",
    links: [
      { label: "Team", href: "/team/" },
      { label: "Hero Agents", href: "/agents/" },
      { label: "Sponsors", href: "/sponsors/" },
      { label: "Dispatches", href: "/dispatches/" },
      { label: "Support", href: "/support/" },
      { label: "Contact", href: "/contact/" },
    ],
  },
];

// Utility bar links separated from primary routing columns.
export const FOOTER_LEGAL: readonly FooterLink[] = [
  { label: "Code of Conduct", href: "/code-of-conduct/" },
  { label: "Privacy", href: "/privacy/" },
  { label: "Terms", href: "/terms/" },
  { label: "Image credits", href: "/credits/" },
];

const withTrailingSlash = (value: string) => (value.endsWith("/") ? value : `${value}/`);

/** True when `href` is an internal path matching the current `pathname`. */
export function isFooterCurrent(href: string, pathname: string): boolean {
  if (!href.startsWith("/")) return false;
  return withTrailingSlash(pathname) === withTrailingSlash(href);
}
