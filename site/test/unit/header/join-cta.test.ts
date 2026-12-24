// @vitest-environment jsdom
// Header "Join" CTA behavior: opens Gameia's quest dialog on /, closes an open
// mobile menu, navigates to /#join from other pages, and leaves modifier clicks
// alone so open-in-new-tab still works.
import { afterEach, describe, expect, it, vi } from "vitest";

import { initSiteNav } from "../../../src/components/ui/site-nav";

const HEADER = `
<header class="site-header">
  <div class="wrap bar">
    <a class="brand" href="/">Colorado Startups</a>
    <button class="menu-toggle" type="button" aria-expanded="false" aria-controls="site-nav">Menu</button>
    <nav id="site-nav" data-collapsible="true">
      <ul><li><a href="/team/">Team</a></li></ul>
      <a class="btn btn--gold cta" href="/community/" data-header-join>Join</a>
    </nav>
  </div>
</header>`;

const header = () => document.querySelector<HTMLElement>(".site-header")!;
const toggle = () => document.querySelector<HTMLButtonElement>(".menu-toggle")!;
const joinBtn = () => document.querySelector<HTMLAnchorElement>("[data-header-join]")!;

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("header Join CTA", () => {
  it("triggers Gameia's quest dialog on /, closes open mobile menu, and sets return focus id", () => {
    document.body.innerHTML = `
      ${HEADER}
      <div data-character-npc="gameia" data-npc-instance="home-hero" data-npc-init="true">
        <a href="/join/slack/" data-npc-open>Open</a>
        <dialog id="npc-quest-dialog-home-hero" hidden></dialog>
      </div>`;
    initSiteNav(header());

    const npcOpen = document.querySelector<HTMLElement>("[data-npc-open]")!;
    const dialog = document.getElementById("npc-quest-dialog-home-hero") as HTMLDialogElement;
    const onNpcOpen = vi.fn((e: Event) => e.preventDefault());
    npcOpen.addEventListener("click", onNpcOpen);

    // Open mobile menu first to verify it closes when launching the dialog.
    toggle().click();
    expect(toggle().getAttribute("aria-expanded")).toBe("true");

    const ev = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    joinBtn().dispatchEvent(ev);

    expect(ev.defaultPrevented).toBe(true);
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(dialog.dataset.npcReturnFocus).toBe("header-join-cta");
    expect(onNpcOpen).toHaveBeenCalledTimes(1);
  });

  it("opens the dialog directly on / if Gameia has not finished initializing", () => {
    document.body.innerHTML = `
      ${HEADER}
      <div data-character-npc="gameia" data-npc-instance="home-hero">
        <a href="/join/slack/" data-npc-open>Open</a>
        <dialog id="npc-quest-dialog-home-hero" hidden></dialog>
      </div>`;
    initSiteNav(header());

    const dialog = document.getElementById("npc-quest-dialog-home-hero") as HTMLDialogElement;
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    joinBtn().dispatchEvent(ev);

    expect(ev.defaultPrevented).toBe(true);
    expect(dialog.hidden).toBe(false);
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(dialog.dataset.npcReturnFocus).toBe("header-join-cta");
  });

  it("navigates to /#join when Gameia is not present on the page", () => {
    document.body.innerHTML = HEADER;
    const assign = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...window.location, assign },
    });
    initSiteNav(header());

    const ev = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    joinBtn().dispatchEvent(ev);

    expect(ev.defaultPrevented).toBe(true);
    expect(assign).toHaveBeenCalledWith("/#join");
  });

  it("does not intercept modifier clicks", () => {
    document.body.innerHTML = HEADER;
    const assign = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...window.location, assign },
    });
    initSiteNav(header());

    const ev = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, metaKey: true });
    joinBtn().dispatchEvent(ev);

    expect(ev.defaultPrevented).toBe(false);
    expect(assign).not.toHaveBeenCalled();
  });
});
