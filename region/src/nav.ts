// Five clean top-level navigation slots for all seven regional .co sites,
// matching coloradostartups.org (#359) while keeping every contract surface
// from sites/contract.json inside <nav id="site-nav" aria-label="Main">.
// Colympus lives in the single primary gold CTA beside the Search button.
import { SLACK_LINK } from "@cs/guildalf";
import { mainNav, type NavLink, type Surface } from "@cs/webseidon/nav";

export const MAIN_SITE_URL = "https://coloradostartups.org";
export const COLYMPUS_URL = `${MAIN_SITE_URL}/colympus/`;
export const FOUNDERS_GUILD_URL = `${MAIN_SITE_URL}/founders/`;
export const REGION_GAMES_URL = `${MAIN_SITE_URL}/regions/#leaderboard-title`;
export const ECONOMIC_DEVELOPMENT_URL = `${MAIN_SITE_URL}/economic-development/`;
export const LEADERBOARDS_URL = `${MAIN_SITE_URL}/leaderboards/`;

export interface RegionNavItem {
  href: string;
  label: string;
  also?: readonly string[];
  external?: boolean;
}

export interface RegionNavGroup {
  id: string;
  label: string;
  items: readonly RegionNavItem[];
}

export type RegionTopNavEntry = RegionNavItem | RegionNavGroup;

export function isRegionNavGroup(entry: RegionTopNavEntry): entry is RegionNavGroup {
  return "items" in entry;
}

function surfaceById(surfaces: readonly Surface[], id: string): Surface {
  const found = surfaces.find((s) => s.id === id);
  if (!found) throw new Error(`sites/contract.json is missing required surface "${id}"`);
  return found;
}

function surfaceItem(surfaces: readonly Surface[], id: string): RegionNavItem {
  const s = surfaceById(surfaces, id);
  const also = s.paths.length > 1 ? s.paths.slice(1) : undefined;
  return {
    href: s.paths[0],
    label: s.label,
    ...(also ? { also } : {}),
  };
}

/**
 * Builds the 5-slot regional main navigation. Calls mainNav() first so any
 * site extraLink that clashes with a contract label or path throws immediately.
 */
export function buildRegionNav(
  surfaces: readonly Surface[],
  ownLinks: readonly NavLink[] = [],
): RegionTopNavEntry[] {
  // Enforce contract non-collision rules on site extraLinks.
  mainNav(surfaces, ownLinks);

  const aboutLink = ownLinks.find((l) => l.href === "/about/") ?? { id: "about", label: "About", href: "/about/" };
  const otherOwn = ownLinks
    .filter((l) => l.href !== "/about/")
    .map((l): RegionNavItem => ({ href: l.href, label: l.label }));

  const connectSurface = surfaceById(surfaces, "connect");
  // Keep primary href on /connect/ to match coloradostartups.org (#361) while
  // marking /ai/ current via `also`. Both /connect/ and /ai/ are contract paths.
  const connectHref = connectSurface.paths.includes("/connect/") ? "/connect/" : connectSurface.paths[0];
  const connectAlso = connectSurface.paths.filter((p) => p !== connectHref);

  return [
    {
      id: "regions",
      label: "Regions",
      items: [
        surfaceItem(surfaces, "map"),
        { href: aboutLink.href, label: aboutLink.label },
        { href: "/directory/", label: "Directory" },
        ...otherOwn,
        { href: `${MAIN_SITE_URL}/regions/`, label: "All 7 Regions", external: true },
        { href: REGION_GAMES_URL, label: "8-Metric Region Games", external: true },
      ],
    },
    {
      id: "leaderboards",
      label: "Leaderboards",
      items: [
        surfaceItem(surfaces, "startups"),
        surfaceItem(surfaces, "investors"),
        surfaceItem(surfaces, "angel-investors"),
        surfaceItem(surfaces, "sponsors"),
        surfaceItem(surfaces, "mentors"),
        { href: ECONOMIC_DEVELOPMENT_URL, label: "Economic Dev & SBDC", external: true },
        { href: `${MAIN_SITE_URL}/contributors/`, label: "Contributors", external: true },
        { href: LEADERBOARDS_URL, label: "All Leaderboards", external: true },
      ],
    },
    {
      id: "resources",
      label: "Resources",
      items: [
        surfaceItem(surfaces, "resources"),
        { href: `${MAIN_SITE_URL}/perks/`, label: "Perks", external: true },
        { href: `${MAIN_SITE_URL}/startup-credits/`, label: "Credits", external: true },
        { href: `${MAIN_SITE_URL}/guides/`, label: "Guides", external: true },
        { href: "/sources/", label: "Open Data & Sources" },
      ],
    },
    surfaceItem(surfaces, "events"),
    {
      id: "community",
      label: "Community",
      items: [
        surfaceItem(surfaces, "community"),
        { href: FOUNDERS_GUILD_URL, label: "Founders Guild", external: true },
        { href: SLACK_LINK, label: "Join Slack", external: true },
        { href: `${MAIN_SITE_URL}/contribute/`, label: "Contribute", external: true },
        surfaceItem(surfaces, "search"),
        {
          href: connectHref,
          label: connectSurface.label,
          ...(connectAlso.length > 0 ? { also: connectAlso } : {}),
        },
        { href: `${MAIN_SITE_URL}/agents/`, label: "Hero Agents", external: true },
      ],
    },
  ];
}

/** True when the page at `pathname` sits in this item's section. */
export function isNavCurrent(item: RegionNavItem, pathname: string): boolean {
  if (item.external) return false;
  return [item.href, ...(item.also ?? [])].some((prefix) => pathname.startsWith(prefix));
}

/** True when any link inside a top-level entry matches `pathname`. */
export function isEntryCurrent(entry: RegionTopNavEntry, pathname: string): boolean {
  return isRegionNavGroup(entry) ? entry.items.some((item) => isNavCurrent(item, pathname)) : isNavCurrent(entry, pathname);
}
