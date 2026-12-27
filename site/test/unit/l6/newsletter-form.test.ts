// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { newsletterCopy } from "../../../src/components/newsletter/copy";
import { initNewsletterAuth, initNewsletterForms } from "../../../src/components/newsletter/signup";
import { track } from "../../../src/lib/track";
import type { FormError } from "../../../worker/lib/forms";

vi.mock("../../../src/lib/track", () => ({ track: vi.fn(() => true) }));

// Every code the Worker can send back has a message, and nothing more. The
// Record type fails to compile when the two lists drift.
const WORKER_CODES: Record<FormError, true> = {
  invalid: true,
  verification: true,
  ratelimit: true,
  delivery: true,
  unavailable: true,
};

describe("newsletter copy", () => {
  it("has exactly one message per Worker error code", () => {
    expect(Object.keys(newsletterCopy.errors).sort()).toEqual(Object.keys(WORKER_CODES).sort());
  });
  it("uses the Startupers name and the decision 23 description", () => {
    expect(newsletterCopy.title).toBe("Get Startupers");
    expect(newsletterCopy.description).toBe(
      "Colorado founders, startups and builders: wins, lessons and events from the Colorado Startups community.",
    );
  });
});

const ORIGIN = "https://coloradostartups.org";

function page(returnTo: string): Document {
  document.body.innerHTML = `
    <form data-newsletter data-return-to="${returnTo}" data-submit-event="newsletter_submit">
      <input name="email" /><input name="ts" value="" />
      ${Object.keys(newsletterCopy.errors).map((c) => `<p data-error="${c}" hidden></p>`).join("")}
    </form>`;
  return document;
}
const shown = (doc: Document) =>
  [...doc.querySelectorAll<HTMLElement>("[data-error]")].filter((e) => !e.hidden).map((e) => e.dataset.error);

describe("initNewsletterForms", () => {
  it("stamps the load time", () => {
    const doc = page("/");
    initNewsletterForms(doc, { origin: ORIGIN, pathname: "/", search: "" });
    expect(Number(doc.querySelector<HTMLInputElement>('[name="ts"]')!.value)).toBeGreaterThan(0);
  });
  it("shows the message for a known code on this page's form", () => {
    const doc = page("/community/");
    initNewsletterForms(doc, { origin: ORIGIN, pathname: "/community/", search: "?error=delivery" });
    expect(shown(doc)).toEqual(["delivery"]);
    expect(doc.querySelector('[name="email"]')!.getAttribute("aria-invalid")).toBe("true");
  });
  it("stays quiet for an unknown code or another page's form", () => {
    const doc = page("/community/");
    initNewsletterForms(doc, { origin: ORIGIN, pathname: "/community/", search: '?error="]x' });
    initNewsletterForms(doc, { origin: ORIGIN, pathname: "/", search: "?error=invalid" });
    expect(shown(doc)).toEqual([]);
  });

  // M1c: a rejection sends newsletter_submit with ok false; track() is mocked.
  it("sends newsletter_submit with ok false for a rejection on this page's form, and nothing otherwise", () => {
    vi.mocked(track).mockClear();
    const doc = page("/newsletter/");
    const from = `${ORIGIN}/newsletter/`;
    initNewsletterForms(doc, { origin: ORIGIN, pathname: "/newsletter/", search: "" }, from, "navigate");
    initNewsletterForms(doc, { origin: ORIGIN, pathname: "/", search: "?error=invalid" }, from, "navigate");
    expect(track).not.toHaveBeenCalled();
    initNewsletterForms(doc, { origin: ORIGIN, pathname: "/newsletter/", search: "?error=ratelimit" }, from, "navigate");
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("newsletter_submit", { where: "newsletter", ok: false });
  });

  it("sends nothing when the ?error= page is reloaded or opened from a link, and still shows the message", () => {
    vi.mocked(track).mockClear();
    const doc = page("/newsletter/");
    const loc = { origin: ORIGIN, pathname: "/newsletter/", search: "?error=ratelimit" };
    initNewsletterForms(doc, loc, `${ORIGIN}/newsletter/?error=ratelimit`, "reload");
    initNewsletterForms(doc, loc, "", "navigate");
    initNewsletterForms(doc, loc, "https://example.org/", "navigate");
    expect(track).not.toHaveBeenCalled();
    expect(shown(doc)).toEqual(["ratelimit"]);
  });
});

function mountNewsletterShell(): Document {
  document.body.innerHTML = `
    <section data-newsletter-shell>
      <div data-newsletter-guest-gate>Guest</div>
      <div data-newsletter-unverified-gate hidden>Unverified</div>
      <div data-newsletter-subscribed hidden>Subscribed</div>
      <form data-newsletter hidden>
        <p data-newsletter-email-display></p>
        <input name="email" value="" />
      </form>
    </section>`;
  return document;
}

describe("initNewsletterAuth", () => {
  it("makes 0 Worker calls when cs_logged_in=1 is absent", async () => {
    const doc = mountNewsletterShell();
    const fetchFn = vi.fn();
    expect(await initNewsletterAuth(doc, { cookie: "", fetchFn: fetchFn as unknown as typeof fetch })).toBe("guest");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("shows unverified gate for signed-in unverified member", async () => {
    const doc = mountNewsletterShell();
    const fetchFn = vi.fn(
      async () => new Response(JSON.stringify({ member: { email: "u@example.org", email_verified: false } }), { status: 200 }),
    );
    expect(
      await initNewsletterAuth(doc, { cookie: "cs_logged_in=1", fetchFn: fetchFn as unknown as typeof fetch }),
    ).toBe("unverified");
    expect((doc.querySelector("[data-newsletter-unverified-gate]") as HTMLElement).hidden).toBe(false);
  });

  it("shows already-subscribed notice ONLY when newsletter_opt_in is true AND resend_sync_status is synced", async () => {
    const doc = mountNewsletterShell();
    const fetchFn = vi.fn(async (url: string) => {
      if (url === "/api/auth/me") {
        return new Response(JSON.stringify({ member: { email: "v@example.org", email_verified: true } }), { status: 200 });
      }
      return new Response(
        JSON.stringify({ preferences: { newsletter_opt_in: true, resend_sync_status: "synced" } }),
        { status: 200 },
      );
    });
    expect(
      await initNewsletterAuth(doc, { cookie: "cs_logged_in=1", fetchFn: fetchFn as unknown as typeof fetch }),
    ).toBe("subscribed");
    expect((doc.querySelector("[data-newsletter-subscribed]") as HTMLElement).hidden).toBe(false);
    expect((doc.querySelector("form[data-newsletter]") as HTMLElement).hidden).toBe(true);
  });

  it("keeps the retryable form visible when newsletter_opt_in is true but resend_sync_status is cap_deferred", async () => {
    const doc = mountNewsletterShell();
    const fetchFn = vi.fn(async (url: string) => {
      if (url === "/api/auth/me") {
        return new Response(JSON.stringify({ member: { email: "cap@example.org", email_verified: true } }), { status: 200 });
      }
      return new Response(
        JSON.stringify({ preferences: { newsletter_opt_in: true, resend_sync_status: "cap_deferred" } }),
        { status: 200 },
      );
    });
    expect(
      await initNewsletterAuth(doc, { cookie: "cs_logged_in=1", fetchFn: fetchFn as unknown as typeof fetch }),
    ).toBe("ready");
    expect((doc.querySelector("[data-newsletter-subscribed]") as HTMLElement).hidden).toBe(true);
    expect((doc.querySelector("form[data-newsletter]") as HTMLElement).hidden).toBe(false);
  });

  it("shows form with readonly email when verified and not yet subscribed", async () => {
    const doc = mountNewsletterShell();
    const fetchFn = vi.fn(async (url: string) => {
      if (url === "/api/auth/me") {
        return new Response(JSON.stringify({ member: { email: "v@example.org", email_verified: true } }), { status: 200 });
      }
      return new Response(JSON.stringify({ preferences: { newsletter_opt_in: false } }), { status: 200 });
    });
    expect(
      await initNewsletterAuth(doc, { cookie: "cs_logged_in=1", fetchFn: fetchFn as unknown as typeof fetch }),
    ).toBe("ready");
    const form = doc.querySelector("form[data-newsletter]") as HTMLFormElement;
    expect(form.hidden).toBe(false);
    const emailInput = form.elements.namedItem("email") as HTMLInputElement;
    expect(emailInput.value).toBe("v@example.org");
    expect(emailInput.readOnly).toBe(true);
  });
});
