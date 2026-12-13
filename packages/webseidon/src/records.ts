// The never-empty rule. A region site shows its own records first, then the rest
// of Colorado, so a tab is never blank. The main site has no region and shows all.

/** Splits records by region, each group in the order it arrived. */
export function regionFirst<T extends { region: string }>(records: readonly T[], region: string | null): { own: T[]; statewide: T[] } {
  if (region === null) return { own: [...records], statewide: [] };
  return {
    own: records.filter((r) => r.region === region),
    statewide: records.filter((r) => r.region !== region),
  };
}
