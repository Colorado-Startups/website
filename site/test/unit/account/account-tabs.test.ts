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
    expect(ACCOUNT_TAB_IDS).toContain("security");
    expect(ACCOUNT_TAB_IDS).toContain("ai-apps");
    for (const id of ACCOUNT_TAB_IDS) {
      expect(sanitizeAccountTab(id)).toBe(id);
      expect(sanitizeAccountTab(`#${id}`)).toBe(id);
      expect(accountDestinationForTab(id)).toBe(`/account/#${id}`);
      expect(accountDestinationForTab(`#${id}`)).toBe(`/account/#${id}`);
    }
    expect(loginHrefFromAccountLocation("", "#security")).toBe("/login/?tab=security");
    expect(accountDestinationFromParams(new URLSearchParams("tab=security"))).toBe(
      "/account/#security",
    );
    expect(loginHrefFromAccountLocation("", "#ai-apps")).toBe("/login/?tab=ai-apps");
    expect(accountDestinationFromParams(new URLSearchParams("tab=ai-apps"))).toBe(
      "/account/#ai-apps",
    );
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
      accountDestinationFromParams(
        new URLSearchParams("claim=investor&target=bart-lorang&entity_kind=individual"),
      ),
    ).toBe("/account/?claim=investor&target=bart-lorang&entity_kind=individual#claims");
    expect(
      loginHrefFromAccountLocation("?claim=investor&target=bart-lorang&entity_kind=individual", "#claims"),
    ).toBe("/login/?tab=claims&claim=investor&target=bart-lorang&entity_kind=individual");
    expect(
      accountDestinationFromParams(new URLSearchParams("claim=investor&entity_kind=bogus")),
    ).toBe("/account/?claim=investor#claims");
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
        <input name="consent_code_of_conduct" type="checkbox" checked />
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
      "/account/?claim=economic-development&target=boulder-economic-council#claims",
    );
  });

  it("validates safe same-origin ?next= return paths and rejects open redirects", () => {
    for (const valid of [
      "/leaderboard/rate/",
      "/leaderboard/rate/?target=jumpcloud",
      "/leaderboard/rate/?target=jumpcloud#rate-karma",
      "/investors/rate/?target=peak-ventures",
      "/angel-investors/rate/?target=bart-lorang",
      "/contributors/rate/?target=soul-craft",
      "/sponsor-leaderboard/rate/?target=example-sponsor",
      "/mentors/rate/?target=example-mentor",
      "/economic-development/rate/?target=boulder-economic-council",
      "/connect/",
      "/connect/#claim-quest",
      "/directory/",
      "/directory/?q=founder",
      "/ecosystem-canvas/suggest/",
      "/event-calendar/submit/",
      "/join/slack/",
      "/newsletter/",
      "/#join",
      "/agents/#mcp-servers",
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
      "/",
      "/?foo=bar",
      "/agents/",
      "/agents/#other",
      "/#other",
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
        <input name="consent_code_of_conduct" type="checkbox" checked />
        <input name="consent_terms" type="checkbox" checked />
        <input name="consent_privacy" type="checkbox" checked />
        <p data-form-status hidden></p>
        <button type="submit">Sign up</button>
      </form>
      <form data-form="oauth-complete">
        <input name="email" type="email" value="oauth@example.com" />
        <input name="consent_code_of_conduct" type="checkbox" checked />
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
    expect(signupBody.consent_code_of_conduct).toBe(true);
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(2));
    expect(navigate).toHaveBeenLastCalledWith(nextUrl);

    const completeForm = document.querySelector<HTMLFormElement>('form[data-form="oauth-complete"]')!;
    completeForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(3));
    const completeBody = JSON.parse(String(((fetchMock.mock.calls as unknown[][])[3]![1] as RequestInit).body));
    expect(completeBody.consent_code_of_conduct).toBe(true);
    expect(navigate).toHaveBeenLastCalledWith(nextUrl);
  });

  it("does not save cs_mcp_ai_choice on OAuth link clicks now that /login/ is decoupled from AI desktop apps", () => {
    document.body.innerHTML = `<div data-login-page>
      <div data-login-banner hidden></div>
      <a data-oauth-link data-provider="github" href="/api/auth/oauth/github/start?intent=login">GitHub</a>
    </div>`;

    initLoginPage();

    const gh = document.querySelector<HTMLAnchorElement>('[data-provider="github"]')!;
    gh.addEventListener("click", (e) => e.preventDefault());
    gh.click();
    expect(window.localStorage.getItem("cs_mcp_ai_choice")).toBeNull();
  });

  it("navigates to sanitized server next on oauth-complete without appending ai_client", async () => {
    window.history.replaceState(null, "", "/login/?mode=oauth-complete&provider=bluesky");
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, ai_client: "zed", next: "/account/#preferences" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const navigate = vi.fn();

    document.body.innerHTML = `<div data-login-page>
      <div data-login-banner hidden></div>
      <form data-form="oauth-complete">
        <input name="email" type="email" value="oauth@example.com" />
        <input name="consent_code_of_conduct" type="checkbox" checked />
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
    expect(navigate).toHaveBeenCalledWith("/account/#preferences");
    expect(window.localStorage.getItem("cs_mcp_ai_choice")).toBeNull();
  });

  it("makes 0 /api/auth/* calls on anonymous load", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    document.body.innerHTML = `<div data-login-page>
      <div data-login-banner hidden></div>
      <div data-passkey-login-wrap>
        <p data-passkey-login-status hidden></p>
        <button type="button" data-passkey-login-btn><span>Sign in with a passkey</span></button>
      </div>
      <section data-mode-panel="password"></section>
      <section data-mode-panel="mfa" hidden></section>
    </div>`;

    initLoginPage();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("handles mode: mfa_required with TOTP and recovery-code verification", async () => {
    window.history.replaceState(null, "", "/login/?tab=security");
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const path = String(url);
      if (path === "/api/auth/login") {
        return new Response(
          JSON.stringify({ ok: true, mode: "mfa_required", mfa_required: true, methods: ["totp", "recovery_code"] }),
          { status: 200 },
        );
      }
      if (path === "/api/auth/totp/verify") {
        return new Response(
          JSON.stringify({ ok: true, verified: true, mode: "totp", member: { email: "mfa@example.com" } }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ ok: true, verified: true, mode: "recovery_code", member: { email: "mfa@example.com" } }),
        { status: 200 },
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const navigate = vi.fn();

    document.body.innerHTML = `<div data-login-page>
      <div data-login-banner hidden></div>
      <section data-mode-panel="password">
        <form data-form="password">
          <input name="email" type="email" value="mfa@example.com" />
          <input name="password" type="password" value="long-secret-password" />
          <p data-form-status hidden></p>
          <button type="submit">Sign in</button>
        </form>
      </section>
      <section data-mode-panel="mfa" hidden>
        <p data-mfa-subtitle></p>
        <form data-form="mfa-totp">
          <input name="code" type="text" value="123456" />
          <p data-form-status hidden></p>
          <button type="submit">Verify</button>
          <button type="button" data-mfa-switch="recovery">Use recovery</button>
        </form>
        <form data-form="mfa-recovery" hidden>
          <input name="code" type="text" value="AAAA-BBBB-CCCC" />
          <p data-form-status hidden></p>
          <button type="submit">Verify recovery</button>
          <button type="button" data-mfa-switch="totp">Use totp</button>
        </form>
      </section>
    </div>`;

    initLoginPage({ navigate });
    const pwForm = document.querySelector<HTMLFormElement>('form[data-form="password"]')!;
    pwForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-mode-panel="mfa"]')?.hidden).toBe(false);
    });
    expect(navigate).not.toHaveBeenCalled();

    const totpForm = document.querySelector<HTMLFormElement>('form[data-form="mfa-totp"]')!;
    const totpInput = totpForm.querySelector<HTMLInputElement>('input[name="code"]')!;
    totpInput.value = "654321";
    totpForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith("/account/#security"));

    // Recovery code switch & submit.
    document.querySelector<HTMLButtonElement>('[data-mfa-switch="recovery"]')!.click();
    const recForm = document.querySelector<HTMLFormElement>('form[data-form="mfa-recovery"]')!;
    expect(recForm.hidden).toBe(false);
    expect(totpForm.hidden).toBe(true);
    recForm.querySelector<HTMLInputElement>('input[name="code"]')!.value = "WXYZ-1234-5678";
    recForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(2));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/recovery-codes/verify",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ code: "WXYZ-1234-5678" }) }),
    );
  });

  it("wires passkey sign-in button and handles NotAllowedError cleanly without calling verify", async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const path = String(url);
      if (path === "/api/auth/passkey/authenticate/options") {
        return new Response(
          JSON.stringify({
            options: {
              challenge: "dGVzdC1jaGFsbGVuZ2UtMTIzNDU2Nzg5MDEyMzQ1Ng",
              rpId: "coloradostartups.org",
              timeout: 60000,
              userVerification: "preferred",
            },
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ ok: true, mode: "passkey", member: { email: "pk@example.com" } }),
        { status: 200 },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const getCred = vi.fn();
    function FakePkc() {}
    Object.defineProperty(window, "PublicKeyCredential", { value: FakePkc, configurable: true });
    Object.defineProperty(navigator, "credentials", {
      value: { create: vi.fn(), get: getCred },
      configurable: true,
    });

    const navigate = vi.fn();
    document.body.innerHTML = `<div data-login-page>
      <div data-login-banner hidden></div>
      <div data-passkey-login-wrap>
        <p data-passkey-login-status hidden></p>
        <button type="button" data-passkey-login-btn><span>Sign in with a passkey</span></button>
      </div>
      <section data-mode-panel="password"></section>
    </div>`;

    initLoginPage({ navigate });
    const btn = document.querySelector<HTMLButtonElement>("[data-passkey-login-btn]")!;

    // Cancel path: NotAllowedError should never invoke verify.
    const cancelErr = new Error("User canceled");
    cancelErr.name = "NotAllowedError";
    getCred.mockRejectedValueOnce(cancelErr);
    btn.click();
    await vi.waitFor(() => expect(getCred).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();

    // Success path.
    getCred.mockResolvedValueOnce({
      id: "Y3JlZC0x",
      rawId: new Uint8Array([1, 2, 3]).buffer,
      type: "public-key",
      response: {
        clientDataJSON: new Uint8Array([4, 5]).buffer,
        authenticatorData: new Uint8Array([6, 7]).buffer,
        signature: new Uint8Array([8, 9]).buffer,
        userHandle: new Uint8Array([10, 11]).buffer,
      },
      toJSON: () => ({
        id: "Y3JlZC0x",
        rawId: "AQID",
        type: "public-key",
        response: {
          clientDataJSON: "BAU",
          authenticatorData: "Bgc",
          signature: "CAk",
          userHandle: "Cgs",
        },
      }),
    });
    btn.click();
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith("/account/"));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/passkey/authenticate/verify",
      expect.objectContaining({ method: "POST" }),
    );
  });
});
