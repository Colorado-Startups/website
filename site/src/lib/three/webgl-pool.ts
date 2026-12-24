// Shared LRU pool capping simultaneous active WebGL contexts across
// CharacterNpcStage and ColympusQuestBanner controllers. Zero external imports
// so up-front JS stays minimal.

export const MAX_ACTIVE_WEBGL_CONTEXTS = 2;

export interface WebglPoolEntry {
  isVisible: () => boolean;
  evict: () => void;
}

const activeEntries = new Map<symbol, WebglPoolEntry>();

export function acquireWebglSlot(
  id: symbol,
  entry: WebglPoolEntry,
  cap: number = MAX_ACTIVE_WEBGL_CONTEXTS,
): void {
  const limit = Math.max(1, Math.floor(cap));
  if (activeEntries.has(id)) {
    activeEntries.delete(id);
    activeEntries.set(id, entry);
    return;
  }

  while (activeEntries.size >= limit) {
    let victimId: symbol | null = null;
    for (const [candidateId, candidate] of activeEntries.entries()) {
      if (candidateId !== id && !candidate.isVisible()) {
        victimId = candidateId;
        break;
      }
    }
    if (!victimId) {
      for (const candidateId of activeEntries.keys()) {
        if (candidateId !== id) {
          victimId = candidateId;
          break;
        }
      }
    }
    if (!victimId) break;
    const victim = activeEntries.get(victimId);
    activeEntries.delete(victimId);
    victim?.evict();
  }

  activeEntries.set(id, entry);
}

export function touchWebglSlot(id: symbol): void {
  const entry = activeEntries.get(id);
  if (!entry) return;
  activeEntries.delete(id);
  activeEntries.set(id, entry);
}

export function releaseWebglSlot(id: symbol): void {
  activeEntries.delete(id);
}

export function activeWebglSlotCount(): number {
  return activeEntries.size;
}

export function resetWebglPoolForTests(): void {
  activeEntries.clear();
}
