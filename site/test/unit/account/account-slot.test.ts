// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AUTH_STATE_EVENT,
  clearLoggedInCookie,
  hasLoggedInCookie,
  initAccountSlot,
} from "../../../src/components/ui/header/account-slot";

const HEADER = `
<header class="site-header">
  <div class="account-slot" data-account-slot>
    <a class="btn btn--stone account-slot__link" href="/login/" aria-label="Log in" title="Log in" data-account-link>
      <span class="account-slot__label" data-account-label>Log in</span>
    </a>
  </div>
  <a class="btn btn--gold cta" href="/community/" data-header-join>Join</a>
</header>`;

describe("AccountSlot, Join CTA swap, and cs_logged_in cookie gating", () => {
  beforeEach(() => {
    document.body.innerHTML = HEADER;
    document.cookie = "cs_logged_in=; Path=/; Max-Age=0";
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("detects exact cs_logged_in=1 cookie token", () => {
    expect(hasLoggedInCookie("")).toBe(false);
    expect(hasLoggedInCookie("cs_logged_in=0")).toBe(false);
    expect(hasLoggedInCookie("other_cs_logged_in=1")).toBe(false);
    expect(hasLoggedInCookie("cs_logged_in=10")).toBe(false);
    expect(hasLoggedInCookie("cs_logged_in=1")).toBe(true);
    expect(hasLoggedInCookie("foo=bar; cs_logged_in=1; baz=qux")).toBe(true);
  });

  it("keeps Log in (stone) + visible Join for anonymous visitors with 0 fetch calls", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const slot = document.querySelector("[data-account-slot]")!;
    const joinBtn = document.querySelector<HTMLElement>("[data-header-join]")!;
    initAccountSlot(slot, "");

    const link = slot.querySelector<HTMLAnchorElement>("[data-account-link]")!;
    expect(link.getAttribute("href")).toBe("/login/");
    expect(link.getAttribute("aria-label")).toBe("Log in");
    expect(link.textContent?.trim()).toBe("Log in");
    expect(link.dataset.loggedIn).toBeUndefined();
    expect(link.classList.contains("btn--stone")).toBe(true);
    expect(link.classList.contains("btn--gold")).toBe(false);
    expect(joinBtn.hidden).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("promotes Account to btn--gold and hides Join when cs_logged_in=1 with 0 fetch calls", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const slot = document.querySelector("[data-account-slot]")!;
    const joinBtn = document.querySelector<HTMLElement>("[data-header-join]")!;
    initAccountSlot(slot, "cs_logged_in=1");

    const link = slot.querySelector<HTMLAnchorElement>("[data-account-link]")!;
    expect(link.getAttribute("href")).toBe("/account/");
    expect(link.getAttribute("aria-label")).toBe("Account");
    expect(link.textContent?.trim()).toBe("Account");
    expect(link.dataset.loggedIn).toBe("true");
    expect(link.classList.contains("btn--gold")).toBe(true);
    expect(link.classList.contains("btn--stone")).toBe(false);
    expect(joinBtn.hidden).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reverts header to Log in (stone) + visible Join when clearLoggedInCookie broadcasts cs:auth-state", () => {
    document.cookie = "cs_logged_in=1; Path=/";
    const slot = document.querySelector("[data-account-slot]")!;
    const joinBtn = document.querySelector<HTMLElement>("[data-header-join]")!;
    const link = slot.querySelector<HTMLAnchorElement>("[data-account-link]")!;
    const listener = vi.fn();
    window.addEventListener(AUTH_STATE_EVENT, listener);

    initAccountSlot(slot);
    expect(link.classList.contains("btn--gold")).toBe(true);
    expect(joinBtn.hidden).toBe(true);

    clearLoggedInCookie();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(link.getAttribute("href")).toBe("/login/");
    expect(link.textContent?.trim()).toBe("Log in");
    expect(link.dataset.loggedIn).toBeUndefined();
    expect(link.classList.contains("btn--stone")).toBe(true);
    expect(link.classList.contains("btn--gold")).toBe(false);
    expect(joinBtn.hidden).toBe(false);

    window.removeEventListener(AUTH_STATE_EVENT, listener);
  });
});
