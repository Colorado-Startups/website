// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import {
  initAccountSubmitGate,
  initAuthGatedSubmitLinks,
} from "../../../src/components/forms/account-submit-gate.client";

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
});
