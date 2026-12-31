// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import {
  buildProviderLinkHref,
  initAccountSubmitGate,
  initAuthGatedSubmitLinks,
  resolveCalendarCtaHref,
} from "../../../src/components/forms/account-submit-gate.client";
import { sanitizeReturnPath } from "../../../src/lib/auth/return-path";

function mount(emailFieldName: "email" | "submitter_email" = "email"): Document {
  document.body.innerHTML = `
    <div data-account-submit-shell>
      <div data-submit-guest-gate>Guest</div>
      <div data-submit-unverified-gate hidden>Unverified</div>
      <form data-account-submit-form hidden>
        <p data-submit-verified-banner data-verified-note="Linked privately."></p>
        <input name="${emailFieldName}" value="" />
      </form>
    </div>`;
  return document;
}

describe("initAccountSubmitGate", () => {
  it("makes 0 Worker calls when cs_logged_in=1 is absent", async () => {
    const doc = mount();
    const fetchFn = vi.fn();
    const state = await initAccountSubmitGate(doc, { cookie: "", fetchFn: fetchFn as unknown as typeof fetch });
    expect(state).toBe("guest");
    expect(fetchFn).not.toHaveBeenCalled();
    expect((doc.querySelector("[data-submit-guest-gate]") as HTMLElement).hidden).toBe(false);
    expect((doc.querySelector("form[data-account-submit-form]") as HTMLElement).hidden).toBe(true);
  });

  it("clears the hint cookie and stays on guest gate on 401", async () => {
    const doc = mount();
    const clearCookieFn = vi.fn();
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }));
    const state = await initAccountSubmitGate(doc, {
      cookie: "cs_logged_in=1",
      fetchFn: fetchFn as unknown as typeof fetch,
      clearCookieFn,
    });
    expect(state).toBe("guest");
    expect(clearCookieFn).toHaveBeenCalledTimes(1);
  });

  it("shows unverified gate for signed-in unverified member", async () => {
    const doc = mount();
    const fetchFn = vi.fn(
      async () =>
        new Response(JSON.stringify({ member: { email: "new@example.org", email_verified: false } }), { status: 200 }),
    );
    const state = await initAccountSubmitGate(doc, {
      cookie: "cs_logged_in=1",
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(state).toBe("unverified");
    expect((doc.querySelector("[data-submit-guest-gate]") as HTMLElement).hidden).toBe(true);
    expect((doc.querySelector("[data-submit-unverified-gate]") as HTMLElement).hidden).toBe(false);
    expect((doc.querySelector("form[data-account-submit-form]") as HTMLElement).hidden).toBe(true);
  });

  it.each(["email", "submitter_email"] as const)(
    "unlocks form, locks %s to readonly, and updates banner for verified member",
    async (fieldName) => {
      const doc = mount(fieldName);
      const fetchFn = vi.fn(
        async () =>
          new Response(
            JSON.stringify({ member: { email: "verified@example.org", email_verified: true } }),
            { status: 200 },
          ),
      );
      const state = await initAccountSubmitGate(doc, {
        cookie: "cs_logged_in=1",
        fetchFn: fetchFn as unknown as typeof fetch,
      });
      expect(state).toBe("verified");
      const form = doc.querySelector("form[data-account-submit-form]") as HTMLFormElement;
      expect(form.hidden).toBe(false);
      const emailInput = form.elements.namedItem(fieldName) as HTMLInputElement;
      expect(emailInput.value).toBe("verified@example.org");
      expect(emailInput.readOnly).toBe(true);
      expect((doc.querySelector("[data-submit-verified-banner]") as HTMLElement).textContent).toBe(
        "Signed in as verified@example.org. Linked privately.",
      );
    },
  );

  it("stays on guest gate without clearing cookie on HTTP 500 or network error", async () => {
    const doc = mount();
    const clearCookieFn = vi.fn();
    const state500 = await initAccountSubmitGate(doc, {
      cookie: "cs_logged_in=1",
      fetchFn: vi.fn(async () => new Response("err", { status: 500 })) as unknown as typeof fetch,
      clearCookieFn,
    });
    expect(state500).toBe("guest");
    expect(clearCookieFn).not.toHaveBeenCalled();

    const stateNet = await initAccountSubmitGate(doc, {
      cookie: "cs_logged_in=1",
      fetchFn: vi.fn(async () => {
        throw new Error("offline");
      }) as unknown as typeof fetch,
      clearCookieFn,
    });
    expect(stateNet).toBe("guest");
    expect(clearCookieFn).not.toHaveBeenCalled();
  });

  it("stays on guest gate when a 200 payload omits member", async () => {
    const doc = mount();
    const state = await initAccountSubmitGate(doc, {
      cookie: "cs_logged_in=1",
      fetchFn: vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })) as unknown as typeof fetch,
    });
    expect(state).toBe("guest");
    expect((doc.querySelector("[data-submit-guest-gate]") as HTMLElement).hidden).toBe(false);
    expect((doc.querySelector("[data-submit-unverified-gate]") as HTMLElement).hidden).toBe(true);
  });

  it("unlocks multiple forms and panels and populates verified readonly email across all of them", async () => {
    document.body.innerHTML = `
      <div data-account-submit-shell>
        <div data-submit-guest-gate>Guest</div>
        <div data-submit-unverified-gate hidden>Unverified</div>
        <form data-account-submit-form hidden>
          <p data-submit-verified-banner data-verified-note="Single event."></p>
          <input name="submitter_email" value="" />
        </form>
        <section data-account-submit-panel hidden>
          <form data-account-submit-form hidden>
            <p data-submit-verified-banner data-verified-note="Recurring feed."></p>
            <input name="submitter_email" value="" />
          </form>
        </section>
      </div>`;
    const fetchFn = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ member: { email: "multi@example.org", email_verified: true } }),
          { status: 200 },
        ),
    );
    const state = await initAccountSubmitGate(document, {
      cookie: "cs_logged_in=1",
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(state).toBe("verified");
    const forms = [...document.querySelectorAll<HTMLFormElement>("form[data-account-submit-form]")];
    expect(forms).toHaveLength(2);
    for (const form of forms) {
      expect(form.hidden).toBe(false);
      const input = form.elements.namedItem("submitter_email") as HTMLInputElement;
      expect(input.value).toBe("multi@example.org");
      expect(input.readOnly).toBe(true);
    }
    expect((document.querySelector("[data-account-submit-panel]") as HTMLElement).hidden).toBe(false);

    const unverifiedState = await initAccountSubmitGate(document, {
      cookie: "cs_logged_in=1",
      fetchFn: vi.fn(
        async () =>
          new Response(
            JSON.stringify({ member: { email: "multi@example.org", email_verified: false } }),
            { status: 200 },
          ),
      ) as unknown as typeof fetch,
    });
    expect(unverifiedState).toBe("unverified");
    for (const form of forms) expect(form.hidden).toBe(true);
    expect((document.querySelector("[data-account-submit-panel]") as HTMLElement).hidden).toBe(true);
  });

  it("scrolls hash target into view on unlock unless ?error= is present, and ignores malformed hashes", async () => {
    document.body.innerHTML = `
      <div data-account-submit-shell>
        <div data-submit-guest-gate>Guest</div>
        <div data-submit-unverified-gate hidden>Unverified</div>
        <section id="recurring-feed" data-account-submit-panel hidden>
          <form data-account-submit-form hidden><input name="submitter_email" /></form>
        </section>
      </div>`;
    const panel = document.getElementById("recurring-feed")!;
    const scrollIntoView = vi.fn();
    panel.scrollIntoView = scrollIntoView;
    const verifiedFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ member: { email: "hash@example.org", email_verified: true } }),
          { status: 200 },
        ),
    ) as unknown as typeof fetch;

    window.history.replaceState({}, "", "/event-calendar/submit/#recurring-feed");
    await initAccountSubmitGate(document, { cookie: "cs_logged_in=1", fetchFn: verifiedFetch });
    expect(scrollIntoView).toHaveBeenCalledTimes(1);

    scrollIntoView.mockClear();
    window.history.replaceState({}, "", "/event-calendar/submit/?error=invalid#recurring-feed");
    await initAccountSubmitGate(document, { cookie: "cs_logged_in=1", fetchFn: verifiedFetch });
    expect(scrollIntoView).not.toHaveBeenCalled();

    window.history.replaceState({}, "", "/event-calendar/submit/#%E0%A4%A");
    await expect(
      initAccountSubmitGate(document, { cookie: "cs_logged_in=1", fetchFn: verifiedFetch }),
    ).resolves.toBe("verified");
    window.history.replaceState({}, "", "/");
  });
});

describe("initAuthGatedSubmitLinks", () => {
  it("rewrites guest CTAs to /login/?next=... and keeps direct href for signed-in members", () => {
    document.body.innerHTML = `
      <a id="res" href="/ecosystem-canvas/suggest/" data-require-account-href="/login/?next=%2Fecosystem-canvas%2Fsuggest%2F">Suggest</a>
      <a id="ev" href="/event-calendar/submit/" data-require-account-href="/login/?next=%2Fevent-calendar%2Fsubmit%2F">Add event</a>
    `;
    const res = document.getElementById("res") as HTMLAnchorElement;
    const ev = document.getElementById("ev") as HTMLAnchorElement;

    expect(initAuthGatedSubmitLinks(document, { cookie: "", win: null })).toBe(2);
    expect(res.getAttribute("href")).toBe("/login/?next=%2Fecosystem-canvas%2Fsuggest%2F");
    expect(ev.getAttribute("href")).toBe("/login/?next=%2Fevent-calendar%2Fsubmit%2F");

    expect(initAuthGatedSubmitLinks(document, { cookie: "cs_logged_in=1", win: null })).toBe(2);
    expect(res.getAttribute("href")).toBe("/ecosystem-canvas/suggest/");
    expect(ev.getAttribute("href")).toBe("/event-calendar/submit/");
  });

  it("updates CTA href when cs:auth-state fires after cookie changes", () => {
    document.body.innerHTML = `
      <a id="res" href="/ecosystem-canvas/suggest/" data-require-account-href="/login/?next=%2Fecosystem-canvas%2Fsuggest%2F">Suggest</a>
    `;
    const res = document.getElementById("res") as HTMLAnchorElement;
    const bus = new EventTarget();
    document.cookie = "cs_logged_in=1; path=/";
    initAuthGatedSubmitLinks(document, { win: bus });
    expect(res.getAttribute("href")).toBe("/ecosystem-canvas/suggest/");

    document.cookie = "cs_logged_in=; Max-Age=0; path=/";
    bus.dispatchEvent(new Event("cs:auth-state"));
    expect(res.getAttribute("href")).toBe("/login/?next=%2Fecosystem-canvas%2Fsuggest%2F");
  });

  it("strips and restores download attribute on gated .ics links across auth states", () => {
    document.body.innerHTML = `
      <a id="ics" href="/calendar.ics" download data-require-account-href="/login/?next=%2Fevent-calendar%2F%23subscribe-calendar">Download .ics</a>
    `;
    const ics = document.getElementById("ics") as HTMLAnchorElement;

    initAuthGatedSubmitLinks(document, { cookie: "", win: null });
    expect(ics.getAttribute("href")).toBe("/login/?next=%2Fevent-calendar%2F%23subscribe-calendar");
    expect(ics.hasAttribute("download")).toBe(false);

    initAuthGatedSubmitLinks(document, { cookie: "cs_logged_in=1", win: null });
    expect(ics.getAttribute("href")).toBe("/calendar.ics");
    expect(ics.hasAttribute("download")).toBe(true);
  });

  it("rewrites calendar subscribe links for guests and restores direct URLs for signed-in members", () => {
    document.body.innerHTML = `
      <a id="feed" href="https://calendar.google.com/calendar/r?cid=abc" data-require-account-href="/login/?next=%2Fevent-calendar%2F%23all-events">Subscribe</a>
      <a id="apple" href="webcal://coloradostartups.org/calendar.ics" data-require-account-href="/login/?next=%2Fevent-calendar%2F%23subscribe-calendar">Apple</a>
    `;
    const feed = document.getElementById("feed") as HTMLAnchorElement;
    const apple = document.getElementById("apple") as HTMLAnchorElement;

    expect(initAuthGatedSubmitLinks(document, { cookie: "", win: null })).toBe(2);
    expect(feed.getAttribute("href")).toBe("/login/?next=%2Fevent-calendar%2F%23all-events");
    expect(apple.getAttribute("href")).toBe("/login/?next=%2Fevent-calendar%2F%23subscribe-calendar");

    expect(initAuthGatedSubmitLinks(document, { cookie: "cs_logged_in=1", win: null })).toBe(2);
    expect(feed.getAttribute("href")).toBe("https://calendar.google.com/calendar/r?cid=abc");
    expect(apple.getAttribute("href")).toBe("webcal://coloradostartups.org/calendar.ics");
  });

  it("routes signed-in members to intent=link for configured unlinked providers and unlocks linked/unconfigured ones", async () => {
    document.body.innerHTML = `
      <a id="google" href="https://calendar.google.com/calendar/render?cid=abc" data-require-account-href="/login/?next=%2Fevent-calendar%2F" data-require-provider="google" data-require-provider-next="/event-calendar/#subscribe-calendar">Google</a>
      <a id="outlook" href="https://outlook.office.com/calendar/0/addfromweb" data-require-account-href="/login/?next=%2Fevent-calendar%2F" data-require-provider="microsoft" data-require-provider-next="/event-calendar/#subscribe-calendar">Outlook</a>
      <a id="apple" href="webcal://coloradostartups.org/calendar.ics" data-require-account-href="/login/?next=%2Fevent-calendar%2F" data-require-provider="apple" data-require-provider-next="/event-calendar/#subscribe-calendar">Apple</a>
      <a id="ics" href="/calendar.ics" download data-require-account-href="/login/?next=%2Fevent-calendar%2F">Download</a>
    `;
    const google = document.getElementById("google") as HTMLAnchorElement;
    const outlook = document.getElementById("outlook") as HTMLAnchorElement;
    const apple = document.getElementById("apple") as HTMLAnchorElement;
    const ics = document.getElementById("ics") as HTMLAnchorElement;

    const fetchSessionMeFn = vi.fn(async () => ({
      ok: true,
      status: 200,
      member: { email: "founder@co.org", email_verified: true },
      linkedProviders: ["google"],
      configuredProviders: { google: true, microsoft: true, apple: false },
    }));

    initAuthGatedSubmitLinks(document, {
      cookie: "cs_logged_in=1",
      win: null,
      fetchSessionMeFn,
    });
    await new Promise((r) => setTimeout(r, 0));

    expect(fetchSessionMeFn).toHaveBeenCalledTimes(1);
    expect(google.getAttribute("href")).toBe("https://calendar.google.com/calendar/render?cid=abc");
    expect(outlook.getAttribute("href")).toBe(
      buildProviderLinkHref("microsoft", "/event-calendar/#subscribe-calendar"),
    );
    expect(apple.getAttribute("href")).toBe("webcal://coloradostartups.org/calendar.ics");
    expect(ics.getAttribute("href")).toBe("/calendar.ics");
    expect(ics.hasAttribute("download")).toBe(true);
  });

  it("auto-activates Apple link gate once Apple is configured and unlinked", () => {
    expect(
      resolveCalendarCtaHref({
        directHref: "webcal://coloradostartups.org/calendar.ics",
        loginHref: "/login/?next=%2Fevent-calendar%2F",
        requiredProvider: "apple",
        nextPath: "/event-calendar/#subscribe-calendar",
        loggedIn: true,
        linkedProviders: [],
        configuredProviders: { apple: true },
      }),
    ).toBe("/api/auth/oauth/apple/start?intent=link&next=%2Fevent-calendar%2F%23subscribe-calendar");
  });

  it("makes 0 session calls for guests even when data-require-provider is present", () => {
    document.body.innerHTML = `
      <a id="google" href="https://calendar.google.com/calendar/render?cid=abc" data-require-account-href="/login/?next=%2Fevent-calendar%2F" data-require-provider="google" data-require-provider-next="/event-calendar/">Google</a>
    `;
    const fetchSessionMeFn = vi.fn();
    initAuthGatedSubmitLinks(document, { cookie: "", win: null, fetchSessionMeFn });
    expect(fetchSessionMeFn).not.toHaveBeenCalled();
    expect((document.getElementById("google") as HTMLAnchorElement).getAttribute("href")).toBe(
      "/login/?next=%2Fevent-calendar%2F",
    );
  });

  it("collapses Outlook variants to one link when unlinked and shows only matching type when linked", () => {
    const html = `
      <a id="o365" href="https://outlook.office.com/cal" data-outlook-variant="work" data-require-account-href="/login/?next=%2Fevent-calendar%2F%23subscribe-calendar" data-require-provider="microsoft" data-require-provider-next="/event-calendar/#subscribe-calendar">Outlook 365</a>
      <a id="olive" href="https://outlook.live.com/cal" data-outlook-variant="personal" data-require-account-href="/login/?next=%2Fevent-calendar%2F%23subscribe-calendar" data-require-provider="microsoft" data-require-provider-next="/event-calendar/#subscribe-calendar">Outlook.com</a>
    `;

    // Guest: single "Outlook" link -> login.
    document.body.innerHTML = html;
    initAuthGatedSubmitLinks(document, { cookie: "", win: null });
    let o365 = document.getElementById("o365") as HTMLAnchorElement;
    let olive = document.getElementById("olive") as HTMLAnchorElement;
    expect(o365.hidden).toBe(false);
    expect(o365.textContent).toBe("Outlook");
    expect(olive.hidden).toBe(true);

    // Signed-in unlinked: single "Outlook" link -> Microsoft OAuth link.
    document.body.innerHTML = html;
    initAuthGatedSubmitLinks(document, {
      cookie: "cs_logged_in=1",
      win: null,
      linkedProviders: [],
      configuredProviders: { microsoft: true },
      microsoftAccountType: null,
    });
    o365 = document.getElementById("o365") as HTMLAnchorElement;
    olive = document.getElementById("olive") as HTMLAnchorElement;
    expect(o365.hidden).toBe(false);
    expect(o365.textContent).toBe("Outlook");
    expect(o365.getAttribute("href")).toBe(
      "/api/auth/oauth/microsoft/start?intent=link&next=%2Fevent-calendar%2F%23subscribe-calendar",
    );
    expect(olive.hidden).toBe(true);

    // Signed-in linked work account: only Outlook 365.
    document.body.innerHTML = html;
    initAuthGatedSubmitLinks(document, {
      cookie: "cs_logged_in=1",
      win: null,
      linkedProviders: ["microsoft"],
      configuredProviders: { microsoft: true },
      microsoftAccountType: "work",
    });
    o365 = document.getElementById("o365") as HTMLAnchorElement;
    olive = document.getElementById("olive") as HTMLAnchorElement;
    expect(o365.hidden).toBe(false);
    expect(o365.textContent).toBe("Outlook 365");
    expect(o365.getAttribute("href")).toBe("https://outlook.office.com/cal");
    expect(olive.hidden).toBe(true);

    // Signed-in linked personal account: only Outlook.com.
    document.body.innerHTML = html;
    initAuthGatedSubmitLinks(document, {
      cookie: "cs_logged_in=1",
      win: null,
      linkedProviders: ["microsoft"],
      configuredProviders: { microsoft: true },
      microsoftAccountType: "personal",
    });
    o365 = document.getElementById("o365") as HTMLAnchorElement;
    olive = document.getElementById("olive") as HTMLAnchorElement;
    expect(o365.hidden).toBe(true);
    expect(olive.hidden).toBe(false);
    expect(olive.textContent).toBe("Outlook.com");
    expect(olive.getAttribute("href")).toBe("https://outlook.live.com/cal");

    // Signed-in linked ambiguous type: both shown.
    document.body.innerHTML = html;
    initAuthGatedSubmitLinks(document, {
      cookie: "cs_logged_in=1",
      win: null,
      linkedProviders: ["microsoft"],
      configuredProviders: { microsoft: true },
      microsoftAccountType: null,
    });
    o365 = document.getElementById("o365") as HTMLAnchorElement;
    olive = document.getElementById("olive") as HTMLAnchorElement;
    expect(o365.hidden).toBe(false);
    expect(olive.hidden).toBe(false);
  });
});

describe("sanitizeReturnPath for /event-calendar/", () => {
  it("accepts /event-calendar/ and its section hashes while rejecting external URLs", () => {
    expect(sanitizeReturnPath("/event-calendar/")).toBe("/event-calendar/");
    expect(sanitizeReturnPath("/event-calendar/#subscribe-calendar")).toBe("/event-calendar/#subscribe-calendar");
    expect(sanitizeReturnPath("/event-calendar/#all-events")).toBe("/event-calendar/#all-events");
    expect(sanitizeReturnPath("/event-calendar/submit/")).toBe("/event-calendar/submit/");
    expect(sanitizeReturnPath("https://evil.example/event-calendar/")).toBeNull();
    expect(sanitizeReturnPath("//evil.example/event-calendar/")).toBeNull();
  });
});
