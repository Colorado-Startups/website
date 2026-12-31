// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { initPortraitMotion } from "../../../src/components/team/portrait-motion.client";

function makeDom(videoCount = 2) {
  const cards = Array.from({ length: videoCount }, (_, i) => {
    return `<div class="person__frame" data-living-portrait="true">
      <video data-portrait-video muted loop playsinline preload="none"></video>
    </div>`;
  }).join("");
  const doc = new DOMParser().parseFromString(
    `<section>
      <button type="button" data-portrait-motion-toggle aria-pressed="false" hidden>Pause portrait motion</button>
      ${cards}
    </section>`,
    "text/html",
  );
  const toggle = doc.querySelector<HTMLButtonElement>("[data-portrait-motion-toggle]")!;
  const videos = [...doc.querySelectorAll<HTMLVideoElement>("[data-portrait-video]")];
  const frames = [...doc.querySelectorAll<HTMLElement>("[data-living-portrait]")];
  for (const v of videos) {
    v.play = vi.fn(() => Promise.resolve());
    v.pause = vi.fn();
  }
  return { doc, toggle, videos, frames };
}

function makeObserverHarness() {
  let cb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;
  const observed: Element[] = [];
  const disconnect = vi.fn();
  const createObserver = (
    callback: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void,
  ) => {
    cb = callback;
    return {
      observe: (el: Element) => {
        observed.push(el);
      },
      disconnect,
    };
  };
  const emit = (entries: Array<{ target: Element; isIntersecting: boolean }>) => cb?.(entries);
  return { createObserver, observed, disconnect, emit };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("initPortraitMotion", () => {
  it("hides the toggle and exits cleanly when no portrait videos are present", () => {
    const { doc, toggle } = makeDom(0);
    const dispose = initPortraitMotion(doc, { matchMedia: () => ({ matches: false }) });
    expect(toggle.hidden).toBe(true);
    expect(doc.documentElement.dataset.portraitMotionReady).toBeUndefined();
    dispose();
  });

  it("plays intersecting videos, marks data-portrait-playing, and pauses when offscreen", async () => {
    const { doc, toggle, videos, frames } = makeDom(2);
    const obs = makeObserverHarness();
    const dispose = initPortraitMotion(doc, {
      matchMedia: () => ({ matches: false }),
      createObserver: obs.createObserver,
    });

    expect(toggle.hidden).toBe(false);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(toggle.textContent?.trim()).toBe("Pause portrait motion");
    expect(obs.observed).toEqual(videos);

    obs.emit([{ target: videos[0]!, isIntersecting: true }]);
    await flush();
    expect(videos[0]!.play).toHaveBeenCalledTimes(1);
    expect(frames[0]!.dataset.portraitPlaying).toBe("true");
    expect(frames[1]!.dataset.portraitPlaying).toBeUndefined();

    obs.emit([{ target: videos[0]!, isIntersecting: false }]);
    expect(videos[0]!.pause).toHaveBeenCalled();
    expect(frames[0]!.dataset.portraitPlaying).toBeUndefined();

    dispose();
    expect(obs.disconnect).toHaveBeenCalledTimes(1);
  });

  it("toggles aria-pressed with static button text and pauses/resumes visible videos", async () => {
    const { doc, toggle, videos, frames } = makeDom(1);
    const obs = makeObserverHarness();
    const dispose = initPortraitMotion(doc, {
      matchMedia: () => ({ matches: false }),
      createObserver: obs.createObserver,
    });

    obs.emit([{ target: videos[0]!, isIntersecting: true }]);
    await flush();
    expect(frames[0]!.dataset.portraitPlaying).toBe("true");

    toggle.click();
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(toggle.textContent?.trim()).toBe("Pause portrait motion");
    expect(videos[0]!.pause).toHaveBeenCalled();
    expect(frames[0]!.dataset.portraitPlaying).toBeUndefined();

    toggle.click();
    await flush();
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(videos[0]!.play).toHaveBeenCalledTimes(2);
    expect(frames[0]!.dataset.portraitPlaying).toBe("true");

    dispose();
  });

  it("respects prefers-reduced-motion: reduce initially and on change", async () => {
    const initial = makeDom(1);
    const obsInit = makeObserverHarness();
    const disposeInit = initPortraitMotion(initial.doc, {
      matchMedia: () => ({ matches: true }),
      createObserver: obsInit.createObserver,
    });
    expect(initial.toggle.hidden).toBe(true);
    obsInit.emit([{ target: initial.videos[0]!, isIntersecting: true }]);
    await flush();
    expect(initial.videos[0]!.play).not.toHaveBeenCalled();
    disposeInit();

    const dyn = makeDom(1);
    const obsDyn = makeObserverHarness();
    let listener: ((e: { matches: boolean }) => void) | null = null;
    const disposeDyn = initPortraitMotion(dyn.doc, {
      matchMedia: () => ({
        matches: false,
        addEventListener: (_t, l) => {
          listener = l;
        },
        removeEventListener: () => undefined,
      }),
      createObserver: obsDyn.createObserver,
    });
    obsDyn.emit([{ target: dyn.videos[0]!, isIntersecting: true }]);
    await flush();
    expect(dyn.frames[0]!.dataset.portraitPlaying).toBe("true");

    listener!({ matches: true });
    expect(dyn.toggle.hidden).toBe(true);
    expect(dyn.videos[0]!.pause).toHaveBeenCalled();
    expect(dyn.frames[0]!.dataset.portraitPlaying).toBeUndefined();
    disposeDyn();
  });

  it("sets muted, defaultMuted, and playsInline before play() and resumes on visibilitychange", async () => {
    const { doc, videos, frames } = makeDom(1);
    const video = videos[0]!;
    let mutedAtPlay: boolean | undefined;
    let defaultMutedAtPlay: boolean | undefined;
    let playsInlineAtPlay: boolean | undefined;
    video.play = vi.fn(() => {
      mutedAtPlay = video.muted;
      defaultMutedAtPlay = video.defaultMuted;
      playsInlineAtPlay = video.playsInline;
      return Promise.resolve();
    });
    const obs = makeObserverHarness();
    const dispose = initPortraitMotion(doc, {
      matchMedia: () => ({ matches: false }),
      createObserver: obs.createObserver,
    });

    obs.emit([{ target: video, isIntersecting: true }]);
    await flush();
    expect(mutedAtPlay).toBe(true);
    expect(defaultMutedAtPlay).toBe(true);
    expect(playsInlineAtPlay).toBe(true);
    expect(frames[0]!.dataset.portraitPlaying).toBe("true");

    Object.defineProperty(doc, "visibilityState", { value: "visible", configurable: true });
    doc.dispatchEvent(new Event("visibilitychange"));
    await flush();
    expect(video.play).toHaveBeenCalledTimes(2);

    // The `playing` event marks the frame even if play() resolved earlier without it.
    delete frames[0]!.dataset.portraitPlaying;
    video.dispatchEvent(new Event("playing"));
    expect(frames[0]!.dataset.portraitPlaying).toBe("true");

    // Visibility changes while hidden do not replay.
    Object.defineProperty(doc, "visibilityState", { value: "hidden", configurable: true });
    doc.dispatchEvent(new Event("visibilitychange"));
    await flush();
    expect(video.play).toHaveBeenCalledTimes(2);

    // Visibility changes while user-paused do not replay.
    const toggle = doc.querySelector<HTMLButtonElement>("[data-portrait-motion-toggle]")!;
    toggle.click();
    Object.defineProperty(doc, "visibilityState", { value: "visible", configurable: true });
    doc.dispatchEvent(new Event("visibilitychange"));
    await flush();
    expect(video.play).toHaveBeenCalledTimes(2);

    dispose();
    toggle.click();
    doc.dispatchEvent(new Event("visibilitychange"));
    await flush();
    expect(video.play).toHaveBeenCalledTimes(2);
  });
});
