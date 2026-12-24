// Shared LRU pool and mount serializer capping simultaneous active WebGL
// contexts across CharacterNpcStage and ColympusQuestBanner controllers.
// Zero external imports so up-front JS stays minimal.

export const MAX_ACTIVE_WEBGL_CONTEXTS = 2;

export interface WebglPoolEntry {
  isHidden?: () => boolean;
  isVisible: () => boolean;
  evict: () => void;
}

const activeEntries = new Map<symbol, WebglPoolEntry>();
let mountQueue: Promise<void> = Promise.resolve();

export function enqueueWebglMount<T>(fn: () => Promise<T>): Promise<T> {
  const result = mountQueue.then(fn);
  mountQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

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
      if (candidateId !== id && candidate.isHidden?.()) {
        victimId = candidateId;
        break;
      }
    }
    if (!victimId) {
      for (const [candidateId, candidate] of activeEntries.entries()) {
        if (candidateId !== id && !candidate.isVisible()) {
          victimId = candidateId;
          break;
        }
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

export function activeWebglSlotCountExcluding(id: symbol): number {
  return activeEntries.has(id) ? activeEntries.size - 1 : activeEntries.size;
}

export function resetWebglPoolForTests(): void {
  activeEntries.clear();
  mountQueue = Promise.resolve();
}
