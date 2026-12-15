// Progressive enhancement: hydrates live World Impact Karma tier pills from D1
// across Startups, Investors, Sponsors, and Mentors directory cards/rows.

interface RatingAggregateEntry {
  target_id: string;
  tier?: { id: string; label: string };
}

interface RatingsPayload {
  entries?: RatingAggregateEntry[];
  gated_target_ids?: string[];
}

export function hydrateBoardRatings(options: {
  endpoint: string;
  slotAttr: string;
  tierDatasetKey: string;
}): void {
  const { endpoint, slotAttr, tierDatasetKey } = options;
  void (async () => {
    try {
      const res = await fetch(endpoint);
      if (!res.ok) return;
      const data = (await res.json()) as RatingsPayload;
      const slots = new Map<string, HTMLElement>();
      for (const slot of document.querySelectorAll<HTMLElement>(`[data-${slotAttr}]`)) {
        const key = slotAttr.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
        const id = slot.dataset[key];
        if (id) slots.set(id, slot);
      }
      for (const entry of data.entries ?? []) {
        const slot = slots.get(entry.target_id);
        if (!slot || !entry.tier) continue;
        const p = document.createElement("p");
        p.className = "pills";
        const span = document.createElement("span");
        span.dataset[tierDatasetKey] = entry.tier.id;
        span.textContent = entry.tier.label;
        p.appendChild(span);
        slot.replaceChildren(p);
      }
      for (const id of data.gated_target_ids ?? []) {
        const slot = slots.get(id);
        if (!slot) continue;
        const p = document.createElement("p");
        p.className = "meta";
        const link = document.createElement("a");
        link.href = "https://guild.coloradostartups.org/";
        link.textContent = "verified members";
        p.appendChild(document.createTextNode("Community feedback gated to "));
        p.appendChild(link);
        p.appendChild(document.createTextNode("."));
        slot.replaceChildren(p);
      }
    } catch {
      // Progressive enhancement only; static snapshot stays intact offline.
    }
  })();
}
