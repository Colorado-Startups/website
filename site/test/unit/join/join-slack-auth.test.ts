// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { initSlackJoinAuth } from "../../../src/components/join/join-slack-auth.client";

function mount(): Document {
  document.body.innerHTML = `
    <div data-slack-join-shell>
      <div data-slack-guest-gate>Guest</div>
      <div data-slack-unverified-gate hidden>Unverified</div>
      <form data-join-form hidden>
        <p data-slack-verified-banner></p>
        <input name="first_name" value="" />
        <input name="last_name" value="" />
        <input name="email" value="" />
        <input name="linkedin" value="" />
        <select name="describes">
          <option value="">Choose</option>
          <option value="founder">Founder</option>
        </select>
      </form>
    </div>`;
  return document;
}

describe("initSlackJoinAuth", () => {
  it("makes 0 Worker calls when cs_logged_in=1 is absent", async () => {
    const doc = mount();
    const fetchFn = vi.fn();
    const state = await initSlackJoinAuth(doc, { cookie: "", fetchFn: fetchFn as unknown as typeof fetch });
    expect(state).toBe("guest");
    expect(fetchFn).not.toHaveBeenCalled();
    expect((doc.querySelector("[data-slack-guest-gate]") as HTMLElement).hidden).toBe(false);
    expect((doc.querySelector("form[data-join-form]") as HTMLElement).hidden).toBe(true);
  });

  it("clears the hint cookie and stays on guest gate on 401", async () => {
    const doc = mount();
    const clearCookieFn = vi.fn();
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }));
    const state = await initSlackJoinAuth(doc, {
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
    const state = await initSlackJoinAuth(doc, {
      cookie: "cs_logged_in=1",
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(state).toBe("unverified");
    expect((doc.querySelector("[data-slack-guest-gate]") as HTMLElement).hidden).toBe(true);
    expect((doc.querySelector("[data-slack-unverified-gate]") as HTMLElement).hidden).toBe(false);
    expect((doc.querySelector("form[data-join-form]") as HTMLElement).hidden).toBe(true);
  });

  it("unlocks form, locks email to readonly, and prefills profile fields for verified member", async () => {
    const doc = mount();
    const fetchFn = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            member: {
              email: "verified@example.org",
              email_verified: true,
              display_name: "Ada Lovelace",
              linkedin_url: "https://linkedin.com/in/ada",
              role: "founder",
            },
          }),
          { status: 200 },
        ),
    );
    const state = await initSlackJoinAuth(doc, {
      cookie: "cs_logged_in=1",
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(state).toBe("verified");
    const form = doc.querySelector("form[data-join-form]") as HTMLFormElement;
    expect(form.hidden).toBe(false);
    const emailInput = form.elements.namedItem("email") as HTMLInputElement;
    expect(emailInput.value).toBe("verified@example.org");
    expect(emailInput.readOnly).toBe(true);
    expect((form.elements.namedItem("first_name") as HTMLInputElement).value).toBe("Ada");
    expect((form.elements.namedItem("last_name") as HTMLInputElement).value).toBe("Lovelace");
    expect((form.elements.namedItem("linkedin") as HTMLInputElement).value).toBe("https://linkedin.com/in/ada");
    expect((form.elements.namedItem("describes") as HTMLSelectElement).value).toBe("founder");
  });
});
