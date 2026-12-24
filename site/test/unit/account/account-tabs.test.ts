// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ACCOUNT_TAB_IDS,
  accountDestinationForTab,
  accountDestinationFromParams,
  initAccountTabs,
  loginHrefFromAccountLocation,
  sanitizeAccountTab,
} from "../../../src/components/account/account-tabs";
import { initLoginPage } from "../../../src/components/account/login.client";

afterEach(() => {
  document.body.innerHTML = "";
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("account tab allowlist helpers", () => {
  it("accepts only allowlisted tab IDs with optional leading hash", () => {
    for (const id of ACCOUNT_TAB_IDS) {
      expect(sanitizeAccountTab(id)).toBe(id);
      expect(sanitizeAccountTab(`#${id}`)).toBe(id);
      expect(accountDestinationForTab(id)).toBe(`/account/#${id}`);
      expect(accountDestinationForTab(`#${id}`)).toBe(`/account/#${id}`);
    }
  });

  it("rejects invalid or untrusted tab inputs and falls back to /account/", () => {
    for (const raw of ["../evil", "https://evil.com", "javascript:alert(1)", "unknown", "", null, undefined]) {
      expect(sanitizeAccountTab(raw)).toBeNull();
      expect(accountDestinationForTab(raw)).toBe("/account/");
    }
  });

  it("preserves sanitized claim and target params across /account/ and /login/", () => {
    expect(
      loginHrefFromAccountLocation("?claim=economic-development&target=boulder-economic-council", "#claims"),
    ).toBe("/login/?tab=claims&claim=economic-development&target=boulder-economic-council");
    expect(
      loginHrefFromAccountLocation("?claim=startuper&target=should-drop", "", { mode: "magic" }),
    ).toBe("/login/?mode=magic&tab=claims&claim=startuper");
    expect(
      loginHrefFromAccountLocation("?claim=bogus&target=../evil", "#claims"),
    ).toBe("/login/?tab=claims");

    expect(
      accountDestinationFromParams(
        new URLSearchParams("tab=claims&claim=economic-development&target=boulder-economic-council"),
      ),
    ).toBe("/account/?claim=economic-development&target=boulder-economic-council#claims");
    expect(
      accountDestinationFromParams(new URLSearchParams("claim=investor&target=peak-ventures")),
    ).toBe("/account/?claim=investor&target=peak-ventures#claims");
    expect(
      accountDestinationFromParams(new URLSearchParams("claim=startup&target=INVALID_SLUG!")),
    ).toBe("/account/?claim=startup#claims");
    expect(
      accountDestinationFromParams(new URLSearchParams("tab=https://evil.example&claim=evil")),
    ).toBe("/account/");
  });
});

describe("initAccountTabs hash initialization", () => {
  it("selects the preferences tab when window.location.hash is #preferences", () => {
    window.history.replaceState(null, "", "/account/#preferences");
    document.body.innerHTML = `<div data-account-portal>
      <div role="tablist">
        <button type="button" id="tab-settings" role="tab" aria-selected="true" tabindex="0" data-tab="settings">Settings</button>
        <button type="button" id="tab-preferences" role="tab" aria-selected="false" tabindex="-1" data-tab="preferences">Preferences</button>
      </div>
      <section id="panel-settings" role="tabpanel" data-panel="settings"></section>
      <section id="panel-preferences" role="tabpanel" data-panel="preferences" hidden></section>
    </div>`;

    const root = document.querySelector("[data-account-portal]")!;
    const ctrl = initAccountTabs(root);
    expect(ctrl?.getSelectedId()).toBe("preferences");
    expect(document.getElementById("tab-preferences")?.getAttribute("aria-selected")).toBe("true");
    expect(document.getElementById("panel-preferences")?.hidden).toBe(false);
    expect(document.getElementById("panel-settings")?.hidden).toBe(true);
    ctrl?.destroy();
  });
});

describe("initLoginPage tab preservation", () => {
  function mountLoginDom(): HTMLFormElement {
    document.body.innerHTML = `<div data-login-page>
      <div data-login-banner hidden></div>
      <form data-form="password">
        <input name="email" type="email" value="founder@example.com" />
        <input name="password" type="password" value="long-secret-password" />
        <p data-form-status hidden></p>
        <button type="submit">Log in</button>
      </form>
    </div>`;
    return document.querySelector<HTMLFormElement>('form[data-form="password"]')!;
  }

  it("navigates to /account/#preferences after password sign-in when ?tab=preferences", async () => {
    window.history.replaceState(null, "", "/login/?tab=preferences");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const navigate = vi.fn();

    const form = mountLoginDom();
    initLoginPage({ navigate });
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(navigate).toHaveBeenCalledWith("/account/#preferences");
  });

  it("ignores invalid ?tab= values and navigates to /account/", async () => {
    window.history.replaceState(null, "", "/login/?tab=https://evil.example");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const navigate = vi.fn();

    const form = mountLoginDom();
    initLoginPage({ navigate });
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(navigate).toHaveBeenCalledWith("/account/");
  });

  it("preserves ?claim=&target= and defaults to #claims after password sign-in", async () => {
    window.history.replaceState(
      null,
      "",
      "/login/?tab=claims&claim=economic-development&target=boulder-economic-council",
    );
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const navigate = vi.fn();

    const form = mountLoginDom();
    initLoginPage({ navigate });
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(navigate).toHaveBeenCalledWith(
      "/account/?claim=economic-development&target=boulder-economic-council#claims",
    );
  });
});
