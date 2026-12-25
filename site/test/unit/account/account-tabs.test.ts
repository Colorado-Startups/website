// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ACCOUNT_TAB_IDS,
  accountDestinationForTab,
  accountDestinationFromParams,
  initAccountTabs,
  loginHrefFromAccountLocation,
  sanitizeAccountTab,
  sanitizeReturnPath,
} from "../../../src/components/account/account-tabs";
import { initLoginPage } from "../../../src/components/account/login.client";

afterEach(() => {
  document.body.innerHTML = "";
  window.localStorage.clear();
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

  it("forwards sanitized tab/claim/target to OAuth links, magic form payload, and oauth-complete", async () => {
    window.history.replaceState(
      null,
      "",
      "/login/?mode=magic&tab=claims&claim=economic-development&target=boulder-economic-council",
    );
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, ai_client: "claude" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const navigate = vi.fn();

    document.body.innerHTML = `<div data-login-page>
      <div data-login-banner hidden></div>
      <a data-oauth-link href="/api/auth/oauth/github/start?intent=login">GitHub</a>
      <form data-form="magic">
        <input name="email" type="email" value="founder@example.com" />
        <p data-form-status hidden></p>
        <button type="submit">Send link</button>
      </form>
      <form data-form="oauth-complete">
        <input name="display_name" value="Founder" />
        <input name="email" type="email" value="founder@example.com" />
        <input name="consent_terms" type="checkbox" checked />
        <input name="consent_privacy" type="checkbox" checked />
        <p data-form-status hidden></p>
        <button type="submit">Complete</button>
      </form>
    </div>`;

    initLoginPage({ navigate });

    const oauthHref = document.querySelector<HTMLAnchorElement>("[data-oauth-link]")?.getAttribute("href");
    expect(oauthHref).toBe(
      "/api/auth/oauth/github/start?intent=login&tab=claims&claim=economic-development&target=boulder-economic-council",
    );

    const magicForm = document.querySelector<HTMLFormElement>('form[data-form="magic"]')!;
    magicForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const magicInit = (fetchMock.mock.calls as unknown[][])[0]![1] as RequestInit;
    expect(JSON.parse(String(magicInit.body))).toMatchObject({
      email: "founder@example.com",
      mode: "magic",
      tab: "claims",
      claim: "economic-development",
      target: "boulder-economic-council",
    });

    const completeForm = document.querySelector<HTMLFormElement>('form[data-form="oauth-complete"]')!;
    completeForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(navigate).toHaveBeenCalledWith(
      "/account/?claim=economic-development&target=boulder-economic-council&ai_client=claude#claims",
    );
  });

  it("validates safe same-origin ?next= return paths and rejects open redirects", () => {
    for (const valid of [
      "/leaderboard/rate/",
      "/leaderboard/rate/?target=jumpcloud",
      "/leaderboard/rate/?target=jumpcloud#rate-karma",
      "/investors/rate/?target=peak-ventures",
      "/contributors/rate/?target=soul-craft",
      "/sponsor-leaderboard/rate/?target=example-sponsor",
      "/mentors/rate/?target=example-mentor",
      "/economic-development/rate/?target=boulder-economic-council",
      "/connect/",
      "/connect/#claim-quest",
      "/directory/",
      "/directory/?q=founder",
      "/account/#karma",
    ]) {
      expect(sanitizeReturnPath(valid), valid).toBe(valid);
    }

    for (const bad of [
      "https://evil.test/leaderboard/rate/",
      "http://evil.test",
      "//evil.test/leaderboard/rate/",
      "/\\evil.test",
      "javascript:alert(1)",
      "/leaderboard/rate/../../evil",
      "/login/",
      "/other/",
      "",
      null,
      undefined,
    ]) {
      expect(sanitizeReturnPath(bad), String(bad)).toBeNull();
    }
  });

  it("propagates ?next=/leaderboard/rate/?target=jumpcloud across login, signup, magic link, OAuth links, and oauth-complete", async () => {
    const nextUrl = "/leaderboard/rate/?target=jumpcloud";
    window.history.replaceState(
      null,
      "",
      `/login/?mode=password&next=${encodeURIComponent(nextUrl)}`,
    );
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const navigate = vi.fn();

    document.body.innerHTML = `<div data-login-page>
      <div data-login-banner hidden></div>
      <a data-oauth-link href="/api/auth/oauth/github/start?intent=login">GitHub</a>
      <form data-form="password">
        <input name="email" type="email" value="founder@example.com" />
        <input name="password" type="password" value="long-secret-password" />
        <p data-form-status hidden></p>
        <button type="submit">Log in</button>
      </form>
      <form data-form="magic">
        <input name="email" type="email" value="founder@example.com" />
        <p data-form-status hidden></p>
        <button type="submit">Send link</button>
      </form>
      <form data-form="signup">
        <input name="email" type="email" value="new@example.com" />
        <input name="password" type="password" value="long-secret-password" />
        <input name="consent_terms" type="checkbox" checked />
        <input name="consent_privacy" type="checkbox" checked />
        <p data-form-status hidden></p>
        <button type="submit">Sign up</button>
      </form>
      <form data-form="oauth-complete">
        <input name="email" type="email" value="oauth@example.com" />
        <input name="consent_terms" type="checkbox" checked />
        <input name="consent_privacy" type="checkbox" checked />
        <p data-form-status hidden></p>
        <button type="submit">Complete</button>
      </form>
    </div>`;

    initLoginPage({ navigate });

    const oauthHref = document.querySelector<HTMLAnchorElement>("[data-oauth-link]")?.getAttribute("href");
    const parsedOAuth = new URL(oauthHref!, "https://coloradostartups.org");
    expect(parsedOAuth.pathname).toBe("/api/auth/oauth/github/start");
    expect(parsedOAuth.searchParams.get("next")).toBe(nextUrl);

    const pwForm = document.querySelector<HTMLFormElement>('form[data-form="password"]')!;
    pwForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith(nextUrl));

    const magicForm = document.querySelector<HTMLFormElement>('form[data-form="magic"]')!;
    magicForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const magicBody = JSON.parse(String(((fetchMock.mock.calls as unknown[][])[1]![1] as RequestInit).body));
    expect(magicBody.next).toBe(nextUrl);

    const signupForm = document.querySelector<HTMLFormElement>('form[data-form="signup"]')!;
    signupForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const signupBody = JSON.parse(String(((fetchMock.mock.calls as unknown[][])[2]![1] as RequestInit).body));
    expect(signupBody.next).toBe(nextUrl);
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(2));
    expect(navigate).toHaveBeenLastCalledWith(nextUrl);

    const completeForm = document.querySelector<HTMLFormElement>('form[data-form="oauth-complete"]')!;
    completeForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(3));
    expect(navigate).toHaveBeenLastCalledWith(nextUrl);
  });

  it("saves valid cs_mcp_ai_choice on direct OAuth tile click and ignores invalid IDs (#551)", () => {
    document.body.innerHTML = `<div data-login-page>
      <div data-login-banner hidden></div>
      <a data-oauth-link data-provider="github" data-ai-client="zed" href="/api/auth/oauth/github/start?client=zed&intent=login">Zed</a>
      <a data-oauth-link data-provider="github" data-ai-client="bogus" href="/api/auth/oauth/github/start">Bogus</a>
    </div>`;

    initLoginPage();

    const zed = document.querySelector<HTMLAnchorElement>('[data-ai-client="zed"]')!;
    const bogus = document.querySelector<HTMLAnchorElement>('[data-ai-client="bogus"]')!;
    zed.addEventListener("click", (e) => e.preventDefault());
    bogus.addEventListener("click", (e) => e.preventDefault());

    zed.click();
    expect(window.localStorage.getItem("cs_mcp_ai_choice")).toBe("zed");

    bogus.click();
    expect(window.localStorage.getItem("cs_mcp_ai_choice")).toBe("zed");
  });

  it("preserves ai_client on oauth-complete when server next targets /account/ (#551)", async () => {
    window.history.replaceState(null, "", "/login/?mode=oauth-complete&provider=x");
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, ai_client: "zed", next: "/account/#preferences" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const navigate = vi.fn();

    document.body.innerHTML = `<div data-login-page>
      <div data-login-banner hidden></div>
      <form data-form="oauth-complete">
        <input name="email" type="email" value="oauth@example.com" />
        <input name="consent_terms" type="checkbox" checked />
        <input name="consent_privacy" type="checkbox" checked />
        <p data-form-status hidden></p>
        <button type="submit">Complete</button>
      </form>
    </div>`;

    initLoginPage({ navigate });
    const completeForm = document.querySelector<HTMLFormElement>('form[data-form="oauth-complete"]')!;
    completeForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(navigate).toHaveBeenCalledWith("/account/?ai_client=zed#preferences");
  });
});
