// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { STARTUP_CRITERIA } from "@cs/shared";

import { initRatingFormAuth } from "../../../src/components/leaderboard/rating-form.client";
import { parseFanRatingForm } from "../../../src/lib/leaderboard/fan-rating";

function makeFormDom(): Document {
  return new DOMParser().parseFromString(
    `<form method="post" action="/api/fan-rate">
      <div class="field" data-rater-email-field>
        <label for="rate-email">Email</label>
        <input id="rate-email" name="rater_email" type="email" required />
      </div>
      <p class="verified-banner" role="status" data-verified-rater hidden>Verified</p>
      <button type="submit" data-rating-submit>Send verification email</button>
    </form>`,
    "text/html",
  );
}

function startupForm(includeEmail: boolean): FormData {
  const form = new FormData();
  form.append("target_type", "startup");
  form.append("target_id", "example-startup");
  if (includeEmail) form.append("rater_email", "rater@example.com");
  for (const c of STARTUP_CRITERIA) form.append(c.id, "4");
  return form;
}

describe("parseFanRatingForm requireEmail option", () => {
  it("requires rater_email by default and allows omitting it when requireEmail is false", () => {
    const missing = parseFanRatingForm(startupForm(false));
    expect(missing).toEqual({ ok: false, fields: ["rater_email"] });

    const fastPath = parseFanRatingForm(startupForm(false), { requireEmail: false });
    expect(fastPath.ok).toBe(true);
    if (fastPath.ok) {
      expect(fastPath.data.raterEmail).toBe("");
      expect(fastPath.data.weightedScore).toBeCloseTo(4);
    }
  });
});

describe("initRatingFormAuth", () => {
  it("makes zero fetch calls when cs_logged_in=1 cookie is absent", async () => {
    const doc = makeFormDom();
    const fetchFn = vi.fn();
    const upgraded = await initRatingFormAuth(doc, { cookie: "", fetchFn: fetchFn as unknown as typeof fetch });
    expect(upgraded).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(doc.querySelector<HTMLElement>("[data-rater-email-field]")!.hidden).toBe(false);
    expect(doc.querySelector<HTMLInputElement>('input[name="rater_email"]')!.required).toBe(true);
    expect(doc.querySelector<HTMLButtonElement>("[data-rating-submit]")!.textContent).toBe("Send verification email");
  });

  it("keeps email required when the logged-in member is unverified", async () => {
    const doc = makeFormDom();
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ member: { email_verified: false } }), { status: 200 }));
    const upgraded = await initRatingFormAuth(doc, { cookie: "cs_logged_in=1", fetchFn: fetchFn as unknown as typeof fetch });
    expect(upgraded).toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(doc.querySelector<HTMLElement>("[data-rater-email-field]")!.hidden).toBe(false);
    expect(doc.querySelector<HTMLInputElement>('input[name="rater_email"]')!.disabled).toBe(false);
    expect(doc.querySelector<HTMLElement>("[data-verified-rater]")!.hidden).toBe(true);
  });

  it("hides and disables email input and switches button label for verified members", async () => {
    const doc = makeFormDom();
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ member: { email_verified: true } }), { status: 200 }));
    const upgraded = await initRatingFormAuth(doc, { cookie: "other=x; cs_logged_in=1", fetchFn: fetchFn as unknown as typeof fetch });
    expect(upgraded).toBe(true);
    expect(doc.querySelector<HTMLElement>("[data-rater-email-field]")!.hidden).toBe(true);
    const input = doc.querySelector<HTMLInputElement>('input[name="rater_email"]')!;
    expect(input.required).toBe(false);
    expect(input.disabled).toBe(true);
    expect(doc.querySelector<HTMLElement>("[data-verified-rater]")!.hidden).toBe(false);
    expect(doc.querySelector<HTMLButtonElement>("[data-rating-submit]")!.textContent).toBe("Submit verified rating");
  });
});
