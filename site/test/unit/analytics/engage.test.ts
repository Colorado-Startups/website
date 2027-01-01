// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://coloradostartups.org/" }
//
// Unit tests for src/lib/engage.ts: section visibility tracking
// (IntersectionObserver with dwell timer + tall-section fallback) and
// rage-click / dead-click UI friction detection.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installFrictionDetector, observeSections, viewportBucket } from "../../../src/lib/engage";

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

type Beacon = (url: string, data: Blob) => boolean;
type IOCallback = (entries: Partial<IntersectionObserverEntry>[]) => void;

const restores: (() => void)[] = [];
function setProp(target: object, key: string, value: unknown): void {
  const had = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { value, configurable: true, writable: true });
  restores.push(() => (had ? Object.defineProperty(target, key, had) : delete (target as Record<string, unknown>)[key]));
}

let beacon: ReturnType<typeof vi.fn<Beacon>>;
let ioCallback: IOCallback | null = null;
let unobserved: Element[] = [];
let disconnected = false;

class FakeIntersectionObserver {
  constructor(cb: IOCallback) {
    ioCallback = cb;
  }
  observe() {}
  unobserve(el: Element) {
    unobserved.push(el);
  }
  disconnect() {
    disconnected = true;
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("PROD", true);
  ioCallback = null;
  unobserved = [];
  disconnected = false;
  beacon = vi.fn<Beacon>(() => true);
  setProp(navigator, "sendBeacon", beacon);
  setProp(window, "innerWidth", 1440);
  setProp(window, "innerHeight", 800);
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
});

afterEach(() => {
  vi.useRealTimers();
  while (restores.length) restores.pop()!();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

async function sentBodies(): Promise<unknown[]> {
  return Promise.all(beacon.mock.calls.map(async ([, blob]) => JSON.parse(await blob.text())));
}

function mouseClick(el: Element, clientX = 10, clientY = 10, detail = 1): void {
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX, clientY, detail }));
}

describe("viewportBucket", () => {
  it("classifies < 768px as mobile and >= 768px as desktop", () => {
    expect(viewportBucket(390)).toBe("mobile");
    expect(viewportBucket(767)).toBe("mobile");
    expect(viewportBucket(768)).toBe("desktop");
    expect(viewportBucket(1440)).toBe("desktop");
  });
});

describe("observeSections", () => {
  it("fires section_seen once after dwellMs and cancels if scrolled away early", async () => {
    document.body.innerHTML = `
      <section data-engage-section="hero"></section>
      <section data-engage-section="where"></section>
    `;
    const hero = document.querySelector('[data-engage-section="hero"]')!;
    const where = document.querySelector('[data-engage-section="where"]')!;
    const stop = observeSections(document, 800);

    ioCallback!([
      { target: hero, isIntersecting: true, intersectionRatio: 0.6, boundingClientRect: { height: 400 } as DOMRectReadOnly },
      { target: where, isIntersecting: true, intersectionRatio: 0.6, boundingClientRect: { height: 400 } as DOMRectReadOnly },
    ]);
    vi.advanceTimersByTime(400);
    // Scroll away from `where` before dwell completes
    ioCallback!([
      { target: where, isIntersecting: false, intersectionRatio: 0, boundingClientRect: { height: 400 } as DOMRectReadOnly },
    ]);
    vi.advanceTimersByTime(500);

    expect(beacon).toHaveBeenCalledTimes(1);
    expect(unobserved).toEqual([hero]);
    expect(await sentBodies()).toEqual([
      { name: "section_seen", props: { where: "home-desktop", section: "hero" } },
    ]);

    stop();
    expect(disconnected).toBe(true);
  });

  it("triggers tall mobile sections at 15% intersection ratio", async () => {
    setProp(window, "innerWidth", 390);
    setProp(window, "innerHeight", 844);
    document.body.innerHTML = `<section data-engage-section="karma_quests"></section>`;
    const karma = document.querySelector('[data-engage-section="karma_quests"]')!;
    const stop = observeSections(document, 800);

    ioCallback!([
      { target: karma, isIntersecting: true, intersectionRatio: 0.2, boundingClientRect: { height: 2286 } as DOMRectReadOnly },
    ]);
    vi.advanceTimersByTime(800);

    expect(beacon).toHaveBeenCalledTimes(1);
    expect(await sentBodies()).toEqual([
      { name: "section_seen", props: { where: "home-mobile", section: "karma_quests" } },
    ]);
    stop();
  });

  it("cancels section dwell when tab becomes hidden and restarts when visible again", async () => {
    setProp(document, "visibilityState", "visible");
    document.body.innerHTML = `<section data-engage-section="explore"></section>`;
    const explore = document.querySelector('[data-engage-section="explore"]')!;
    const stop = observeSections(document, 800);

    ioCallback!([
      { target: explore, isIntersecting: true, intersectionRatio: 0.6, boundingClientRect: { height: 400 } as DOMRectReadOnly },
    ]);
    vi.advanceTimersByTime(300);

    setProp(document, "visibilityState", "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(1000);
    expect(beacon).not.toHaveBeenCalled();

    setProp(document, "visibilityState", "visible");
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(799);
    expect(beacon).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(beacon).toHaveBeenCalledTimes(1);
    expect(await sentBodies()).toEqual([
      { name: "section_seen", props: { where: "home-desktop", section: "explore" } },
    ]);
    stop();
  });

  it("sends nothing under GPC or Do Not Track", () => {
    setProp(navigator, "globalPrivacyControl", true);
    document.body.innerHTML = `<section data-engage-section="hero"></section>`;
    const stop = observeSections(document, 100);
    expect(ioCallback).toBeNull();
    stop();
    expect(beacon).not.toHaveBeenCalled();
  });
});

describe("installFrictionDetector", () => {
  it("reports rage_click once per section for 3 clicks within 1s and 32px", async () => {
    document.body.innerHTML = `
      <section data-engage-section="explore">
        <button id="btn">Go</button>
      </section>
    `;
    const stop = installFrictionDetector(document);
    const btn = document.getElementById("btn")!;
    mouseClick(btn, 100, 100);
    vi.advanceTimersByTime(200);
    mouseClick(btn, 110, 105);
    vi.advanceTimersByTime(200);
    mouseClick(btn, 105, 110);
    // 4th click in the same section does not emit a duplicate
    vi.advanceTimersByTime(100);
    mouseClick(btn, 105, 110);

    expect(beacon).toHaveBeenCalledTimes(1);
    expect(await sentBodies()).toEqual([
      { name: "ui_friction", props: { where: "home-explore", kind: "rage_click" } },
    ]);
    stop();
  });

  it("ignores keyboard-synthesized clicks (detail === 0) and cross-section clicks at identical coords", () => {
    document.body.innerHTML = `
      <section data-engage-section="hero">
        <button id="a">A</button>
      </section>
      <section data-engage-section="explore">
        <button id="b">B</button>
      </section>
    `;
    const stop = installFrictionDetector(document);
    const a = document.getElementById("a")!;
    const b = document.getElementById("b")!;

    // 3 keyboard activations at (0, 0) with detail === 0 must not emit rage_click.
    mouseClick(a, 0, 0, 0);
    mouseClick(a, 0, 0, 0);
    mouseClick(a, 0, 0, 0);
    expect(beacon).not.toHaveBeenCalled();

    // 2 pointer clicks in hero + 1 pointer click in explore at the exact same coords must not combine.
    mouseClick(a, 100, 100, 1);
    mouseClick(a, 100, 100, 1);
    mouseClick(b, 100, 100, 1);
    expect(beacon).not.toHaveBeenCalled();
    stop();
  });

  it("reports dead_click on non-interactive visual affordances inside <main tabindex='-1'> and ignores links/buttons/text selections", async () => {
    document.body.innerHTML = `
      <main id="main" tabindex="-1">
        <section data-engage-section="hero">
          <span class="hero__pill" id="pill">13,000+ Startupers</span>
          <a id="cta" href="/join/slack/"><span id="inner">Join</span></a>
        </section>
      </main>
    `;
    const stop = installFrictionDetector(document);
    // Clicking inside an interactive link does not report dead_click
    mouseClick(document.getElementById("inner")!, 20, 20);
    expect(beacon).not.toHaveBeenCalled();

    // Clicking a badge pill with no selection reports dead_click
    mouseClick(document.getElementById("pill")!, 50, 50);
    expect(beacon).toHaveBeenCalledTimes(1);
    expect(await sentBodies()).toEqual([
      { name: "ui_friction", props: { where: "home-hero", kind: "dead_click" } },
    ]);
    stop();
  });

  it("never reads or writes cookies or web storage", () => {
    const source = readFileSync(path.join(SITE, "src/lib/engage.ts"), "utf8");
    expect(source).not.toMatch(/document\.cookie|localStorage|sessionStorage|indexedDB|crypto\./);
  });
});
