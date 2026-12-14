// Build-time access to the active resources, grouped the way the directory
// shows them. Owner: L3. Only `status: active` records are public.
import { STAGES, SUBSTAGES, toCard, toGeoCard, type OpenResourceCard, type ResourceCard, type Stage } from "@cs/shared";
import { getCollection } from "astro:content";

export async function activeCards(): Promise<ResourceCard[]> {
  const entries = await getCollection("resources", (e) => e.data.status === "active");
  return entries.map((e) => toCard(e.data)).sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
}

export async function activeGeoCards(): Promise<OpenResourceCard[]> {
  const entries = await getCollection("resources", (e) => e.data.status === "active");
  return entries.map((e) => toGeoCard(e.data)).sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
}

export interface StageGroup<T extends ResourceCard = ResourceCard> {
  stage: Stage;
  total: number;
  substages: { substage: string; cards: T[] }[];
}

/** Stages in journey order, each with its non-empty substages in schema order. */
export function groupByStage<T extends ResourceCard>(cards: readonly T[]): StageGroup<T>[] {
  return STAGES.map((stage) => {
    const substages = SUBSTAGES[stage]
      .map((substage) => ({ substage, cards: cards.filter((c) => c.stage === stage && c.substage === substage) }))
      .filter((g) => g.cards.length > 0);
    return { stage, total: substages.reduce((n, g) => n + g.cards.length, 0), substages };
  });
}
