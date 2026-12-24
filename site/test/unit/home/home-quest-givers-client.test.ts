// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { initHomeQuestGivers } from "../../../src/components/home/home-quest-givers.client";

function buildFixture() {
  const doc = document.implementation.createHTMLDocument("hqg");
  doc.body.innerHTML = `
    <section data-home-quest-givers>
      <button type="button" data-hqg-motion-toggle aria-pressed="false">Pause 3D motion</button>
      <div data-character-npc="webseidon" data-npc-instance="home-connect"></div>
      <div data-character-npc="guildalf" data-npc-instance="home-contribute"></div>
      <div data-character-npc="assistwen" data-npc-instance="home-search"></div>
      <div data-character-npc="resourzeus" data-npc-instance="home-resourcus"></div>
      <div data-character-npc="gameia" data-npc-instance="home-colympus"></div>
    </section>
  `;
  return doc;
}

describe("initHomeQuestGivers", () => {
  it("broadcasts npc-stage:set-paused to all 5 NPCs with a stable button label and supports cleanup", () => {
    const doc = buildFixture();
    const toggle = doc.querySelector<HTMLButtonElement>("[data-hqg-motion-toggle]")!;
    const npcs = [...doc.querySelectorAll<HTMLElement>("[data-character-npc]")];
    const received: Array<{ id: string; paused: boolean }> = [];

    for (const npc of npcs) {
      npc.addEventListener("npc-stage:set-paused", (event) => {
        const detail = (event as CustomEvent<{ paused: boolean }>).detail;
        received.push({ id: npc.dataset.npcInstance!, paused: detail.paused });
      });
    }

    const cleanup = initHomeQuestGivers(doc, {
      matchMedia: () => ({ matches: false }),
    });
    expect(toggle.hidden).toBe(false);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    // Re-init while already mounted is a no-op.
    const dupCleanup = initHomeQuestGivers(doc, {
      matchMedia: () => ({ matches: false }),
    });

    toggle.click();
    expect(toggle.textContent?.trim()).toBe("Pause 3D motion");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(received).toEqual(npcs.map((n) => ({ id: n.dataset.npcInstance!, paused: true })));

    received.length = 0;
    toggle.click();
    expect(toggle.textContent?.trim()).toBe("Pause 3D motion");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(received).toEqual(npcs.map((n) => ({ id: n.dataset.npcInstance!, paused: false })));

    dupCleanup();
    cleanup();
    received.length = 0;
    toggle.click();
    expect(received).toEqual([]);
    expect(doc.querySelector("section")?.hasAttribute("data-hqg-ready")).toBe(false);
  });

  it("hides the toggle and ignores clicks under prefers-reduced-motion: reduce", () => {
    const doc = buildFixture();
    const toggle = doc.querySelector<HTMLButtonElement>("[data-hqg-motion-toggle]")!;
    const listeners = new Set<(e: { matches: boolean }) => void>();
    let events = 0;

    for (const npc of doc.querySelectorAll<HTMLElement>("[data-character-npc]")) {
      npc.addEventListener("npc-stage:set-paused", () => {
        events += 1;
      });
    }

    const cleanup = initHomeQuestGivers(doc, {
      matchMedia: () => ({
        matches: true,
        addEventListener: (_type, cb) => listeners.add(cb),
        removeEventListener: (_type, cb) => listeners.delete(cb),
      }),
    });

    expect(toggle.hidden).toBe(true);
    toggle.click();
    expect(events).toBe(0);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    // Dynamic change back to no-preference reveals the button.
    for (const cb of listeners) cb({ matches: false });
    expect(toggle.hidden).toBe(false);
    toggle.click();
    expect(events).toBe(5);

    cleanup();
    expect(listeners.size).toBe(0);
  });
});
