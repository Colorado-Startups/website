// The main nav every site carries: one link per surface of sites/contract.json,
// under the contract's label, at the contract's first path, in the contract's order.
// scripts/sites/check.mjs grades a live site on exactly this, so the nav is built
// from the contract and never typed by hand.

export interface Surface {
  id: string;
  label: string;
  paths: readonly string[];
}

export interface NavLink {
  id: string;
  label: string;
  href: string;
}

/** The contract's links, then a site's own. A site's own link never takes a contract label or path. */
export function mainNav(surfaces: readonly Surface[], own: readonly NavLink[] = []): NavLink[] {
  const nav = surfaces.map((s) => ({ id: s.id, label: s.label, href: s.paths[0] }));
  for (const link of own) {
    const clash = surfaces.find((s) => s.label.toLowerCase() === link.label.toLowerCase() || s.paths.includes(link.href));
    if (clash) throw new Error(`"${link.label}" at ${link.href} takes the contract's "${clash.label}" (${clash.paths.join(", ")}).`);
  }
  return [...nav, ...own];
}

/** True when the page at `pathname` sits in this link's section. */
export function isCurrent(link: NavLink, pathname: string): boolean {
  return pathname.startsWith(link.href);
}
