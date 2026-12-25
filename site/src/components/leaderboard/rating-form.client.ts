// Account-gated UX controller for RatingForm.astro.
// Guests see the Sign in / Create account gate with 0 Worker calls when
// cs_logged_in=1 is absent. Verified members load and pre-fill their existing
// rating via GET /api/fan-rate/mine and can update it anytime.

import { clearLoggedInCookie, hasLoggedInCookie } from "../ui/header/account-slot";

export type RatingFormAuthState = "guest" | "unverified" | "verified";

export interface RatingFormAuthDeps {
  cookie?: string;
  search?: string;
  fetchFn?: typeof fetch;
  clearCookieFn?: () => void;
}

interface MineRatingResponse {
  rating?: {
    target_type: string;
    target_id: string;
    scores: Record<string, number>;
    weighted_score: number;
    note: string | null;
    updated_at: string;
  } | null;
}

const DEFAULT_VERIFIED_BANNER =
  "Signed in as a verified Colorado Startups member. One active rating per organization; update anytime.";
const LOADED_VERIFIED_BANNER =
  "Loaded your previous rating. Update your scores anytime.";

function clearRadioSelections(form: HTMLFormElement): void {
  for (const input of form.querySelectorAll<HTMLInputElement>('input[type="radio"]')) {
    input.checked = false;
  }
}

export async function initRatingFormAuth(
  doc: Document = document,
  deps: RatingFormAuthDeps = {},
): Promise<RatingFormAuthState> {
  const shell = doc.querySelector<HTMLElement>("[data-rating-shell]");
  const guestGate = doc.querySelector<HTMLElement>("[data-rating-guest-gate]");
  const unverifiedGate = doc.querySelector<HTMLElement>("[data-rating-unverified-gate]");
  const form = doc.querySelector<HTMLFormElement>("[data-rating-form]");
  const loginLink = doc.querySelector<HTMLAnchorElement>("[data-rating-login-link]");
  const signupLink = doc.querySelector<HTMLAnchorElement>("[data-rating-signup-link]");
  const verifyLink = doc.querySelector<HTMLAnchorElement>("[data-rating-verify-link]");
  const verifiedBanner = doc.querySelector<HTMLElement>("[data-verified-rater]");
  const lookupError = doc.querySelector<HTMLElement>("[data-rating-lookup-error]");
  const retryBtn = doc.querySelector<HTMLButtonElement>("[data-rating-retry]");
  const submitBtn = doc.querySelector<HTMLButtonElement>("[data-rating-submit]");
  const select = doc.getElementById("rate-target");
  const noteInput = doc.getElementById("rate-note");

  if (!shell || !guestGate || !unverifiedGate || !form || !submitBtn) return "guest";

  const targetType = shell.dataset.targetType ?? "";
  const returnTo = shell.dataset.returnTo ?? "/leaderboard/rate/";
  const search = deps.search ?? doc.defaultView?.location.search ?? "";
  const params = new URLSearchParams(search);
  const preTarget = params.get("target")?.trim() ?? "";
  const hasValidTarget =
    preTarget.length > 0 &&
    select instanceof HTMLSelectElement &&
    [...select.options].some((opt) => opt.value === preTarget);

  const nextPath = hasValidTarget ? `${returnTo}?target=${encodeURIComponent(preTarget)}` : returnTo;
  if (loginLink) loginLink.setAttribute("href", `/login/?next=${encodeURIComponent(nextPath)}`);
  if (signupLink) signupLink.setAttribute("href", `/login/?mode=signup&next=${encodeURIComponent(nextPath)}`);
  if (verifyLink) verifyLink.setAttribute("href", `/account/?next=${encodeURIComponent(nextPath)}#settings`);
  if (hasValidTarget && select instanceof HTMLSelectElement) {
    select.value = preTarget;
  }

  const cookie = deps.cookie ?? doc.cookie ?? "";
  if (!hasLoggedInCookie(cookie)) {
    return "guest";
  }

  const fetchImpl = deps.fetchFn ?? fetch;
  const clearCookie = deps.clearCookieFn ?? clearLoggedInCookie;

  try {
    const res = await fetchImpl("/api/auth/me", {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    if (res.status === 401) {
      clearCookie();
      return "guest";
    }
    if (!res.ok) return "guest";
    const data = (await res.json()) as { member?: { email_verified?: boolean } };
    if (data?.member?.email_verified !== true) {
      guestGate.hidden = true;
      unverifiedGate.hidden = false;
      form.hidden = true;
      return "unverified";
    }
  } catch {
    return "guest";
  }

  guestGate.hidden = true;
  unverifiedGate.hidden = true;
  form.hidden = false;

  let loadSeq = 0;

  const setScoreInputsDisabled = (disabled: boolean) => {
    for (const radio of form.querySelectorAll<HTMLInputElement>('input[type="radio"]')) {
      radio.disabled = disabled;
    }
    if (noteInput instanceof HTMLTextAreaElement) noteInput.disabled = disabled;
  };

  const resetFormState = () => {
    clearRadioSelections(form);
    if (noteInput instanceof HTMLTextAreaElement) noteInput.value = "";
    if (verifiedBanner) verifiedBanner.textContent = DEFAULT_VERIFIED_BANNER;
    if (lookupError) lookupError.hidden = true;
    submitBtn.textContent = "Submit rating";
  };

  const loadExistingRating = async (targetId: string): Promise<void> => {
    const seq = ++loadSeq;
    resetFormState();
    if (!targetId || !targetType) {
      setScoreInputsDisabled(false);
      submitBtn.disabled = false;
      return;
    }
    let lookupSucceeded = false;
    setScoreInputsDisabled(true);
    submitBtn.disabled = true;
    try {
      const url = `/api/fan-rate/mine?target_type=${encodeURIComponent(targetType)}&target_id=${encodeURIComponent(targetId)}`;
      const res = await fetchImpl(url, {
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
      if (seq !== loadSeq) return;
      if (res.status === 401) {
        clearCookie();
        guestGate.hidden = false;
        unverifiedGate.hidden = true;
        form.hidden = true;
        return;
      }
      if (res.status === 403) {
        guestGate.hidden = true;
        unverifiedGate.hidden = false;
        form.hidden = true;
        return;
      }
      if (!res.ok) {
        if (lookupError) lookupError.hidden = false;
        return;
      }
      const data = (await res.json()) as MineRatingResponse;
      if (seq !== loadSeq) return;
      const isValidPayload =
        data !== null &&
        typeof data === "object" &&
        "rating" in data &&
        (data.rating === null || (typeof data.rating === "object" && !Array.isArray(data.rating)));
      if (!isValidPayload) {
        if (lookupError) lookupError.hidden = false;
        return;
      }
      if (!data.rating) {
        lookupSucceeded = true;
        return;
      }
      clearRadioSelections(form);
      for (const [criterionId, score] of Object.entries(data.rating.scores ?? {})) {
        const value = String(score);
        for (const radio of form.querySelectorAll<HTMLInputElement>('input[type="radio"]')) {
          if (radio.name === criterionId && radio.value === value) {
            radio.checked = true;
          }
        }
      }
      if (noteInput instanceof HTMLTextAreaElement) {
        noteInput.value = data.rating.note ?? "";
      }
      if (verifiedBanner) verifiedBanner.textContent = LOADED_VERIFIED_BANNER;
      submitBtn.textContent = "Update rating";
      lookupSucceeded = true;
    } catch {
      if (seq === loadSeq) {
        resetFormState();
        if (lookupError) lookupError.hidden = false;
      }
    } finally {
      if (seq === loadSeq && !form.hidden) {
        setScoreInputsDisabled(!lookupSucceeded);
        submitBtn.disabled = !lookupSucceeded;
      }
    }
  };

  retryBtn?.addEventListener("click", () => {
    if (select instanceof HTMLSelectElement && select.value) {
      void loadExistingRating(select.value);
    }
  });

  if (select instanceof HTMLSelectElement) {
    select.addEventListener("change", () => {
      void loadExistingRating(select.value);
    });
    if (select.value) {
      await loadExistingRating(select.value);
    }
  }

  return "verified";
}
