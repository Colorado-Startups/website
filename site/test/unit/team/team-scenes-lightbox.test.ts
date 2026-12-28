// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  initTeamScenesLightbox,
  type TeamScenePayload,
} from "../../../src/components/team/team-scenes-lightbox.client";

const SAMPLE_SCENES: TeamScenePayload[] = [
  {
    slug: "incubator-standup",
    title: "Morning Standup at the Foothills House",
    caption: "Guildalf tries to cap standup at 15 minutes.",
    alt: "AI-generated illustration of four Hero Agents at standup.",
    src: "/art/brand/scene-incubator-standup-1200.webp?v=11111111",
    srcset: "/art/brand/scene-incubator-standup-800.webp?v=11111111 800w, /art/brand/scene-incubator-standup-1200.webp?v=11111111 1200w",
    width: 1200,
    height: 800,
    cast: [
      { slug: "guildalf", name: "Guildalf", title: "Community Wizard", href: "#teammate-guildalf" },
    ],
  },
  {
    slug: "demo-day-pitch",
    title: "Demo Day Slide Meltdown",
    caption: "Linken brings an ocarina to a live demo.",
    alt: "AI-generated illustration of two Hero Agents at demo day.",
    src: "/art/brand/scene-demo-day-pitch-1200.webp?v=22222222",
    srcset: "/art/brand/scene-demo-day-pitch-800.webp?v=22222222 800w, /art/brand/scene-demo-day-pitch-1200.webp?v=22222222 1200w",
    width: 1200,
    height: 800,
    cast: [
      { slug: "linken", name: "Linken", title: "Herald of Signal", href: "#teammate-linken" },
    ],
  },
  {
    slug: "whiteboard-algorithm",
    title: "The Three-Hour Whiteboard Debate",
    caption: "Knowstor draws another arrow.",
    alt: "AI-generated illustration of three Hero Agents at a whiteboard.",
    src: "/art/brand/scene-whiteboard-algorithm-1200.webp?v=33333333",
    srcset: "/art/brand/scene-whiteboard-algorithm-800.webp?v=33333333 800w, /art/brand/scene-whiteboard-algorithm-1200.webp?v=33333333 1200w",
    width: 1200,
    height: 800,
    cast: [
      { slug: "resourzeus", name: "Knowstor", title: "Keeper of Guides & Resources", href: "#teammate-resourzeus" },
    ],
  },
];

function mountFixture(): HTMLDialogElement {
  document.body.innerHTML = `
    <div data-team-scenes>
      <button type="button" data-scene-open="0">Open 0</button>
      <button type="button" data-scene-open="1">Open 1</button>
      <button type="button" data-scene-open="2">Open 2</button>
      <script type="application/json" data-scenes-payload>${JSON.stringify(SAMPLE_SCENES)}</script>
      <dialog id="team-scenes-lightbox" data-scenes-dialog closedby="any">
        <p data-lightbox-counter></p>
        <button type="button" data-lightbox-close>Close</button>
        <img data-lightbox-img alt="" />
        <h3 data-lightbox-title></h3>
        <p data-lightbox-caption></p>
        <ul data-lightbox-cast></ul>
        <button type="button" data-lightbox-prev>Prev</button>
        <button type="button" data-lightbox-next>Next</button>
      </dialog>
    </div>
  `;
  const dialog = document.querySelector<HTMLDialogElement>("[data-scenes-dialog]")!;
  // jsdom lacks showModal/close on HTMLDialogElement.
  dialog.showModal = vi.fn(() => {
    dialog.setAttribute("open", "");
  });
  dialog.close = vi.fn(() => {
    dialog.removeAttribute("open");
    dialog.dispatchEvent(new Event("close"));
  });
  return dialog;
}

describe("initTeamScenesLightbox", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("opens on card click, updates image/title/caption/counter/cast, and returns focus on close", async () => {
    const dialog = mountFixture();
    const dispose = initTeamScenesLightbox(document);

    const openBtn = document.querySelector<HTMLButtonElement>('[data-scene-open="1"]')!;
    openBtn.click();

    expect(dialog.showModal).toHaveBeenCalledTimes(1);
    expect(dialog.querySelector("[data-lightbox-title]")?.textContent).toBe("Demo Day Slide Meltdown");
    expect(dialog.querySelector("[data-lightbox-counter]")?.textContent).toBe("Scene 2 of 3");
    expect(dialog.querySelector<HTMLImageElement>("[data-lightbox-img]")?.getAttribute("src")).toBe(
      SAMPLE_SCENES[1]!.src,
    );
    expect(dialog.querySelector("[data-lightbox-cast] a")?.getAttribute("href")).toBe("#teammate-linken");

    const closeBtn = dialog.querySelector<HTMLButtonElement>("[data-lightbox-close]")!;
    closeBtn.click();
    await Promise.resolve();
    expect(dialog.close).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(openBtn);
    dispose();
  });

  it("wraps around on Prev, Next, ArrowLeft, and ArrowRight only while open", () => {
    const dialog = mountFixture();
    const dispose = initTeamScenesLightbox(document);

    // Arrow key while closed should do nothing.
    dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    expect(dialog.querySelector("[data-lightbox-title]")?.textContent).toBe("");

    document.querySelector<HTMLButtonElement>('[data-scene-open="0"]')!.click();
    expect(dialog.querySelector("[data-lightbox-counter]")?.textContent).toBe("Scene 1 of 3");

    dialog.querySelector<HTMLButtonElement>("[data-lightbox-prev]")!.click();
    expect(dialog.querySelector("[data-lightbox-counter]")?.textContent).toBe("Scene 3 of 3");

    dialog.querySelector<HTMLButtonElement>("[data-lightbox-next]")!.click();
    expect(dialog.querySelector("[data-lightbox-counter]")?.textContent).toBe("Scene 1 of 3");

    dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    expect(dialog.querySelector("[data-lightbox-counter]")?.textContent).toBe("Scene 2 of 3");

    dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft" }));
    expect(dialog.querySelector("[data-lightbox-counter]")?.textContent).toBe("Scene 1 of 3");

    dispose();
  });

  it("supports the Safari backdrop pointerdown/pointerup fallback when closedBy is missing", async () => {
    const original = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "closedBy");
    delete (HTMLDialogElement.prototype as { closedBy?: unknown }).closedBy;
    try {
      const dialog = mountFixture();
      dialog.getBoundingClientRect = () =>
        ({ left: 100, right: 500, top: 100, bottom: 400, width: 400, height: 300 } as DOMRect);
      const dispose = initTeamScenesLightbox(document);
      document.querySelector<HTMLButtonElement>('[data-scene-open="0"]')!.click();

      // Press inside, release outside -> must NOT close.
      dialog.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200 }));
      dialog.dispatchEvent(new PointerEvent("pointerup", { clientX: 20, clientY: 20 }));
      await Promise.resolve();
      expect(dialog.close).not.toHaveBeenCalled();

      // Press inside, release inside -> must NOT close.
      dialog.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200 }));
      dialog.dispatchEvent(new PointerEvent("pointerup", { clientX: 250, clientY: 250 }));
      await Promise.resolve();
      expect(dialog.close).not.toHaveBeenCalled();

      // Press outside, release outside -> closes.
      dialog.dispatchEvent(new PointerEvent("pointerdown", { clientX: 10, clientY: 10 }));
      dialog.dispatchEvent(new PointerEvent("pointerup", { clientX: 10, clientY: 10 }));
      await Promise.resolve();
      expect(dialog.close).toHaveBeenCalledTimes(1);

      dispose();
    } finally {
      if (original) {
        Object.defineProperty(HTMLDialogElement.prototype, "closedBy", original);
      }
    }
  });

  it("drops unsafe src, srcset, and cast href values from JSON payload", () => {
    const dialog = mountFixture();
    const payload = document.querySelector<HTMLScriptElement>("[data-scenes-payload]")!;
    payload.textContent = JSON.stringify([
      {
        ...SAMPLE_SCENES[0]!,
        src: "javascript:alert(1)",
      },
      {
        ...SAMPLE_SCENES[1]!,
        srcset: "https://evil.example/a.webp 800w, /art/brand/scene-demo-day-pitch-1200.webp?v=22222222 1200w",
        cast: [
          { slug: "evil", name: "Evil", title: "Bad", href: "javascript:alert(2)" },
          { slug: "ext", name: "Ext", title: "Bad", href: "https://evil.example/#teammate-x" },
          { slug: "linken", name: "Linken", title: "Herald of Signal", href: "#teammate-linken" },
        ],
      },
    ]);

    const dispose = initTeamScenesLightbox(document);
    document.querySelector<HTMLButtonElement>('[data-scene-open="0"]')!.click();

    expect(dialog.querySelector("[data-lightbox-counter]")?.textContent).toBe("Scene 1 of 1");
    expect(dialog.querySelector<HTMLImageElement>("[data-lightbox-img]")?.getAttribute("srcset")).toBe(
      "/art/brand/scene-demo-day-pitch-1200.webp?v=22222222 1200w",
    );
    const links = [...dialog.querySelectorAll<HTMLAnchorElement>("[data-lightbox-cast] a")];
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute("href")).toBe("#teammate-linken");
    dispose();
  });

  it("does not restore focus to the gallery trigger when following a cast link", async () => {
    const dialog = mountFixture();
    const dispose = initTeamScenesLightbox(document);
    const openBtn = document.querySelector<HTMLButtonElement>('[data-scene-open="1"]')!;
    openBtn.click();

    const castLink = dialog.querySelector<HTMLAnchorElement>("[data-lightbox-cast] a")!;
    castLink.focus();
    castLink.click();
    await Promise.resolve();

    expect(dialog.close).toHaveBeenCalledTimes(1);
    expect(document.activeElement).not.toBe(openBtn);
    dispose();
  });

  it("keeps keyboard focus inside the dialog when arrowing from a focused cast link", () => {
    const dialog = mountFixture();
    const dispose = initTeamScenesLightbox(document);
    document.querySelector<HTMLButtonElement>('[data-scene-open="0"]')!.click();

    const firstCastLink = dialog.querySelector<HTMLAnchorElement>("[data-lightbox-cast] a")!;
    firstCastLink.focus();
    expect(document.activeElement).toBe(firstCastLink);

    // Dispatch from activeElement so the event bubbles through the dialog as in browsers.
    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    expect(dialog.querySelector("[data-lightbox-counter]")?.textContent).toBe("Scene 2 of 3");
    expect(dialog.contains(document.activeElement)).toBe(true);

    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    expect(dialog.querySelector("[data-lightbox-counter]")?.textContent).toBe("Scene 3 of 3");
    dispose();
  });
});
