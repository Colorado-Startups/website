// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hasLoggedInCookie, initAccountSlot } from "../../../src/components/ui/header/account-slot";

const SLOT = `
<div class="account-slot" data-account-slot>
  <a class="btn btn--stone account-slot__link" href="/login/" aria-label="Log in" title="Log in" data-account-link>
    <span class="account-slot__label" data-account-label>Log in</span>
  </a>
</div>`;

describe("AccountSlot and cs_logged_in cookie gating", () => {
  beforeEach(() => {
    document.body.innerHTML = SLOT;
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

  it("keeps Log in link to /login/ for anonymous visitors with 0 fetch calls", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const slot = document.querySelector("[data-account-slot]")!;
    initAccountSlot(slot, "");

    const link = slot.querySelector<HTMLAnchorElement>("[data-account-link]")!;
    expect(link.getAttribute("href")).toBe("/login/");
    expect(link.getAttribute("aria-label")).toBe("Log in");
    expect(link.textContent?.trim()).toBe("Log in");
    expect(link.dataset.loggedIn).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("switches to Account link to /account/ when cs_logged_in=1 with 0 fetch calls", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const slot = document.querySelector("[data-account-slot]")!;
    initAccountSlot(slot, "cs_logged_in=1");

    const link = slot.querySelector<HTMLAnchorElement>("[data-account-link]")!;
    expect(link.getAttribute("href")).toBe("/account/");
    expect(link.getAttribute("aria-label")).toBe("Account");
    expect(link.textContent?.trim()).toBe("Account");
    expect(link.dataset.loggedIn).toBe("true");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
