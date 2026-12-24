// Progressive enhancement for RatingForm.astro: hides the email input and
// updates the submit button only when cs_logged_in=1 is set and /api/auth/me
// confirms an email-verified community member session. Anonymous visitors make
// zero Worker requests.

export interface RatingFormAuthDeps {
  cookie?: string;
  fetchFn?: typeof fetch;
}

function hasLoggedInHint(cookie: string): boolean {
  return cookie.split(";").some((part) => part.trim() === "cs_logged_in=1");
}

export async function initRatingFormAuth(
  doc: Document = document,
  deps: RatingFormAuthDeps = {},
): Promise<boolean> {
  const cookie = deps.cookie ?? doc.cookie ?? "";
  if (!hasLoggedInHint(cookie)) return false;

  const emailField = doc.querySelector<HTMLElement>("[data-rater-email-field]");
  const emailInput = doc.querySelector<HTMLInputElement>('input[name="rater_email"]');
  const verifiedBanner = doc.querySelector<HTMLElement>("[data-verified-rater]");
  const submitBtn = doc.querySelector<HTMLButtonElement>("[data-rating-submit]");
  if (!emailField || !emailInput || !verifiedBanner || !submitBtn) return false;

  const fetchImpl = deps.fetchFn ?? fetch;
  try {
    const res = await fetchImpl("/api/auth/me", {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { member?: { email_verified?: boolean } };
    if (data?.member?.email_verified !== true) return false;

    emailField.hidden = true;
    emailInput.required = false;
    emailInput.disabled = true;
    verifiedBanner.hidden = false;
    submitBtn.textContent = "Submit verified rating";
    return true;
  } catch {
    return false;
  }
}
