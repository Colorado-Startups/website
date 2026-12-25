// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { STARTUP_CRITERIA } from "@cs/shared";

import { initRatingFormAuth } from "../../../src/components/leaderboard/rating-form.client";
import { parseFanRatingForm } from "../../../src/lib/leaderboard/fan-rating";

function makeFormDom(): Document {
  const criteriaHtml = STARTUP_CRITERIA.map(
    (c) => `
      <fieldset class="criterion">
        <legend>${c.id}</legend>
        ${[1, 2, 3, 4, 5].map((s) => `<label><input type="radio" name="${c.id}" value="${s}" required /> ${s}</label>`).join("")}
      </fieldset>`,
  ).join("");
  return new DOMParser().parseFromString(
    `<div id="rate-karma" data-rating-shell data-target-type="startup" data-return-to="/leaderboard/rate/">
      <div data-rating-guest-gate>
        <a data-rating-login-link href="/login/?next=%2Fleaderboard%2Frate%2F">Sign in to rate</a>
        <a data-rating-signup-link href="/login/?mode=signup&next=%2Fleaderboard%2Frate%2F">Create account</a>
      </div>
      <div data-rating-unverified-gate hidden>
        <a data-rating-verify-link href="/account/?next=%2Fleaderboard%2Frate%2F#settings">Verify email in Account Settings</a>
      </div>
      <form method="post" action="/api/fan-rate" data-rating-form hidden>
        <p data-verified-rater>Signed in as a verified Colorado Startups member.</p>
        <div role="alert" data-rating-lookup-error hidden>
          <p>We could not load your previous rating.</p>
          <button type="button" data-rating-retry>Retry</button>
        </div>
        <select id="rate-target" name="target_id" required>
          <option value="">Choose one</option>
          <option value="jumpcloud">JumpCloud</option>
          <option value="unrated-co">Unrated Co</option>
        </select>
        ${criteriaHtml}
        <textarea id="rate-note" name="note"></textarea>
        <button type="submit" data-rating-submit>Submit rating</button>
      </form>
    </div>`,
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
  it("makes zero fetch calls for guests and preserves ?target= in /login/?next= links", async () => {
    const doc = makeFormDom();
    const fetchFn = vi.fn();
    const state = await initRatingFormAuth(doc, {
      cookie: "",
      search: "?target=jumpcloud",
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(state).toBe("guest");
    expect(fetchFn).not.toHaveBeenCalled();
    expect(doc.querySelector<HTMLElement>("[data-rating-guest-gate]")!.hidden).toBe(false);
    expect(doc.querySelector<HTMLElement>("[data-rating-unverified-gate]")!.hidden).toBe(true);
    expect(doc.querySelector<HTMLFormElement>("[data-rating-form]")!.hidden).toBe(true);
    const expectedNext = encodeURIComponent("/leaderboard/rate/?target=jumpcloud");
    expect(doc.querySelector<HTMLAnchorElement>("[data-rating-login-link]")!.getAttribute("href")).toBe(
      `/login/?next=${expectedNext}`,
    );
    expect(doc.querySelector<HTMLAnchorElement>("[data-rating-signup-link]")!.getAttribute("href")).toBe(
      `/login/?mode=signup&next=${expectedNext}`,
    );
  });

  it("clears stale cs_logged_in cookie and stays on guest gate on 401", async () => {
    const doc = makeFormDom();
    const clearCookieFn = vi.fn();
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }));
    const state = await initRatingFormAuth(doc, {
      cookie: "cs_logged_in=1",
      fetchFn: fetchFn as unknown as typeof fetch,
      clearCookieFn,
    });
    expect(state).toBe("guest");
    expect(clearCookieFn).toHaveBeenCalledTimes(1);
    expect(doc.querySelector<HTMLElement>("[data-rating-guest-gate]")!.hidden).toBe(false);
    expect(doc.querySelector<HTMLFormElement>("[data-rating-form]")!.hidden).toBe(true);
  });

  it("shows unverified gate linking to /account/#settings and preserves ?target= in ?next=", async () => {
    const doc = makeFormDom();
    const fetchFn = vi.fn(
      async () => new Response(JSON.stringify({ member: { email_verified: false } }), { status: 200 }),
    );
    const state = await initRatingFormAuth(doc, {
      cookie: "cs_logged_in=1",
      search: "?target=jumpcloud",
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(state).toBe("unverified");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(doc.querySelector<HTMLElement>("[data-rating-guest-gate]")!.hidden).toBe(true);
    expect(doc.querySelector<HTMLElement>("[data-rating-unverified-gate]")!.hidden).toBe(false);
    expect(doc.querySelector<HTMLFormElement>("[data-rating-form]")!.hidden).toBe(true);
    expect(doc.querySelector<HTMLAnchorElement>("[data-rating-verify-link]")!.getAttribute("href")).toBe(
      `/account/?next=${encodeURIComponent("/leaderboard/rate/?target=jumpcloud")}#settings`,
    );
  });

  it("pre-fills 7 criteria + note from GET /api/fan-rate/mine, switches to Update rating, and resets on unrated target", async () => {
    const doc = makeFormDom();
    const savedScores = Object.fromEntries(STARTUP_CRITERIA.map((c, idx) => [c.id, idx === 0 ? 5 : 4]));
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/auth/me") {
        return new Response(JSON.stringify({ member: { email_verified: true } }), { status: 200 });
      }
      if (url.includes("target_id=jumpcloud")) {
        return new Response(
          JSON.stringify({
            rating: {
              target_type: "startup",
              target_id: "jumpcloud",
              scores: savedScores,
              weighted_score: 4.2,
              note: "Great team.",
              updated_at: "2026-12-24T00:00:00Z",
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ rating: null }), { status: 200 });
    });

    const state = await initRatingFormAuth(doc, {
      cookie: "cs_logged_in=1",
      search: "?target=jumpcloud",
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(state).toBe("verified");
    expect(doc.querySelector<HTMLFormElement>("[data-rating-form]")!.hidden).toBe(false);
    expect(doc.querySelector<HTMLInputElement>(`input[name="${STARTUP_CRITERIA[0]!.id}"][value="5"]`)!.checked).toBe(true);
    expect(doc.querySelector<HTMLInputElement>(`input[name="${STARTUP_CRITERIA[1]!.id}"][value="4"]`)!.checked).toBe(true);
    expect(doc.querySelector<HTMLTextAreaElement>("#rate-note")!.value).toBe("Great team.");
    expect(doc.querySelector<HTMLButtonElement>("[data-rating-submit]")!.textContent).toBe("Update rating");

    // Switching to an unrated target resets radios, note, and button text.
    const select = doc.querySelector<HTMLSelectElement>("#rate-target")!;
    select.value = "unrated-co";
    select.dispatchEvent(new Event("change"));
    await vi.waitFor(() => {
      expect(doc.querySelector<HTMLButtonElement>("[data-rating-submit]")!.textContent).toBe("Submit rating");
    });
    expect(doc.querySelector<HTMLTextAreaElement>("#rate-note")!.value).toBe("");
    expect(doc.querySelector<HTMLInputElement>(`input[name="${STARTUP_CRITERIA[0]!.id}"][value="5"]`)!.checked).toBe(false);
  });

  it("ignores stale out-of-order /api/fan-rate/mine responses when switching targets rapidly", async () => {
    const doc = makeFormDom();
    let resolveSlow!: (res: Response) => void;
    const slowPromise = new Promise<Response>((resolve) => {
      resolveSlow = resolve;
    });

    const fetchFn = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/auth/me") {
        return Promise.resolve(new Response(JSON.stringify({ member: { email_verified: true } }), { status: 200 }));
      }
      if (url.includes("target_id=jumpcloud")) {
        return slowPromise;
      }
      return Promise.resolve(new Response(JSON.stringify({ rating: null }), { status: 200 }));
    });

    await initRatingFormAuth(doc, {
      cookie: "cs_logged_in=1",
      search: "",
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    const select = doc.querySelector<HTMLSelectElement>("#rate-target")!;
    select.value = "jumpcloud";
    select.dispatchEvent(new Event("change"));
    select.value = "unrated-co";
    select.dispatchEvent(new Event("change"));

    await vi.waitFor(() => {
      expect(fetchFn).toHaveBeenCalledTimes(3);
    });

    resolveSlow(
      new Response(
        JSON.stringify({
          rating: {
            target_type: "startup",
            target_id: "jumpcloud",
            scores: { [STARTUP_CRITERIA[0]!.id]: 5 },
            weighted_score: 5,
            note: "Stale note",
            updated_at: "2026-12-24T00:00:00Z",
          },
        }),
        { status: 200 },
      ),
    );
    await new Promise((r) => setTimeout(r, 10));
    expect(doc.querySelector<HTMLTextAreaElement>("#rate-note")!.value).toBe("");
    expect(doc.querySelector<HTMLButtonElement>("[data-rating-submit]")!.textContent).toBe("Submit rating");
    expect(doc.querySelector<HTMLButtonElement>("[data-rating-submit]")!.disabled).toBe(false);
  });

  it("clears form state and disables submit while switching targets", async () => {
    const doc = makeFormDom();
    let resolveNext!: (res: Response) => void;
    const nextPromise = new Promise<Response>((resolve) => {
      resolveNext = resolve;
    });
    const fetchFn = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/auth/me") {
        return Promise.resolve(new Response(JSON.stringify({ member: { email_verified: true } }), { status: 200 }));
      }
      if (url.includes("target_id=jumpcloud")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              rating: {
                target_type: "startup",
                target_id: "jumpcloud",
                scores: { [STARTUP_CRITERIA[0]!.id]: 5 },
                weighted_score: 5,
                note: "Saved note",
                updated_at: "2026-12-24T00:00:00Z",
              },
            }),
            { status: 200 },
          ),
        );
      }
      return nextPromise;
    });

    await initRatingFormAuth(doc, {
      cookie: "cs_logged_in=1",
      search: "?target=jumpcloud",
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    const submitBtn = doc.querySelector<HTMLButtonElement>("[data-rating-submit]")!;
    const note = doc.querySelector<HTMLTextAreaElement>("#rate-note")!;
    expect(note.value).toBe("Saved note");
    expect(submitBtn.textContent).toBe("Update rating");
    expect(submitBtn.disabled).toBe(false);

    const select = doc.querySelector<HTMLSelectElement>("#rate-target")!;
    select.value = "unrated-co";
    select.dispatchEvent(new Event("change"));

    expect(note.value).toBe("");
    expect(submitBtn.textContent).toBe("Submit rating");
    expect(submitBtn.disabled).toBe(true);
    expect(note.disabled).toBe(true);
    expect(doc.querySelector<HTMLInputElement>(`input[name="${STARTUP_CRITERIA[0]!.id}"][value="5"]`)!.disabled).toBe(true);
    expect(doc.querySelector<HTMLInputElement>(`input[name="${STARTUP_CRITERIA[0]!.id}"][value="5"]`)!.checked).toBe(false);

    resolveNext(new Response(JSON.stringify({ rating: null }), { status: 200 }));
    await vi.waitFor(() => {
      expect(submitBtn.disabled).toBe(false);
    });
    expect(note.disabled).toBe(false);
    expect(doc.querySelector<HTMLInputElement>(`input[name="${STARTUP_CRITERIA[0]!.id}"][value="5"]`)!.disabled).toBe(false);
  });

  it("re-gates on 401 and 403 from /api/fan-rate/mine", async () => {
    for (const [status, expectedGate] of [
      [401, "[data-rating-guest-gate]"],
      [403, "[data-rating-unverified-gate]"],
    ] as const) {
      const doc = makeFormDom();
      const clearCookieFn = vi.fn();
      const fetchFn = vi.fn((input: RequestInfo | URL) => {
        if (String(input) === "/api/auth/me") {
          return Promise.resolve(new Response(JSON.stringify({ member: { email_verified: true } }), { status: 200 }));
        }
        return Promise.resolve(new Response(JSON.stringify({ error: "gated" }), { status }));
      });
      await initRatingFormAuth(doc, {
        cookie: "cs_logged_in=1",
        search: "?target=jumpcloud",
        fetchFn: fetchFn as unknown as typeof fetch,
        clearCookieFn,
      });
      expect(doc.querySelector<HTMLElement>(expectedGate)!.hidden).toBe(false);
      expect(doc.querySelector<HTMLFormElement>("[data-rating-form]")!.hidden).toBe(true);
      expect(clearCookieFn).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    }
  });

  it("keeps submit disabled and shows retry alert on /api/fan-rate/mine failure, then restores on retry", async () => {
    for (const mode of ["http500", "network", "invalid", "false", "zero", "string", "array"] as const) {
      const doc = makeFormDom();
      let mineAttempts = 0;
      const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/api/auth/me") {
          return new Response(JSON.stringify({ member: { email_verified: true } }), { status: 200 });
        }
        mineAttempts += 1;
        if (mineAttempts === 1) {
          if (mode === "network") throw new Error("network down");
          if (mode === "invalid") return new Response(JSON.stringify({ unexpected: true }), { status: 200 });
          if (mode === "false") return new Response(JSON.stringify({ rating: false }), { status: 200 });
          if (mode === "zero") return new Response(JSON.stringify({ rating: 0 }), { status: 200 });
          if (mode === "string") return new Response(JSON.stringify({ rating: "x" }), { status: 200 });
          if (mode === "array") return new Response(JSON.stringify({ rating: [] }), { status: 200 });
          return new Response(JSON.stringify({ error: "unavailable" }), { status: 500 });
        }
        return new Response(
          JSON.stringify({
            rating: {
              target_type: "startup",
              target_id: "jumpcloud",
              scores: { [STARTUP_CRITERIA[0]!.id]: 5 },
              weighted_score: 5,
              note: "Preserved note",
              updated_at: "2026-12-24T00:00:00Z",
            },
          }),
          { status: 200 },
        );
      });

      await initRatingFormAuth(doc, {
        cookie: "cs_logged_in=1",
        search: "?target=jumpcloud",
        fetchFn: fetchFn as unknown as typeof fetch,
      });

      const submitBtn = doc.querySelector<HTMLButtonElement>("[data-rating-submit]")!;
      const lookupError = doc.querySelector<HTMLElement>("[data-rating-lookup-error]")!;
      const retryBtn = doc.querySelector<HTMLButtonElement>("[data-rating-retry]")!;
      const note = doc.querySelector<HTMLTextAreaElement>("#rate-note")!;
      const select = doc.querySelector<HTMLSelectElement>("#rate-target")!;
      const firstRadio = doc.querySelector<HTMLInputElement>(`input[name="${STARTUP_CRITERIA[0]!.id}"][value="5"]`)!;

      expect(submitBtn.disabled, mode).toBe(true);
      expect(note.disabled, mode).toBe(true);
      expect(firstRadio.disabled, mode).toBe(true);
      expect(select.disabled, mode).toBe(false);
      expect(retryBtn.disabled, mode).toBe(false);
      expect(lookupError.hidden, mode).toBe(false);

      retryBtn.click();
      await vi.waitFor(() => {
        expect(submitBtn.disabled, mode).toBe(false);
      });
      expect(note.disabled, mode).toBe(false);
      expect(firstRadio.disabled, mode).toBe(false);
      expect(lookupError.hidden, mode).toBe(true);
      expect(note.value, mode).toBe("Preserved note");
      expect(submitBtn.textContent, mode).toBe("Update rating");
    }
  });

  it("hides lookup error and enables submit on confirmed rating: null", async () => {
    const doc = makeFormDom();
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/auth/me") {
        return new Response(JSON.stringify({ member: { email_verified: true } }), { status: 200 });
      }
      return new Response(JSON.stringify({ rating: null }), { status: 200 });
    });

    await initRatingFormAuth(doc, {
      cookie: "cs_logged_in=1",
      search: "?target=jumpcloud",
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    expect(doc.querySelector<HTMLElement>("[data-rating-lookup-error]")!.hidden).toBe(true);
    expect(doc.querySelector<HTMLButtonElement>("[data-rating-submit]")!.disabled).toBe(false);
    expect(doc.querySelector<HTMLButtonElement>("[data-rating-submit]")!.textContent).toBe("Submit rating");
  });
});
