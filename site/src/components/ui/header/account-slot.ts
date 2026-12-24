// Client helper for the compact header Log in / Account control and
// cs_logged_in=1 gating across /login/ and /account/. Zero network calls:
// anonymous visitors never trigger /api/auth/me or any Worker call.

const LOGGED_IN_COOKIE_NAME = "cs_logged_in";

export function hasLoggedInCookie(cookieString?: string): boolean {
  const source = cookieString ?? (typeof document !== "undefined" ? document.cookie : "");
  if (!source) return false;
  for (const part of source.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key === LOGGED_IN_COOKIE_NAME) return val === "1";
  }
  return false;
}

export function clearLoggedInCookie(): void {
  if (typeof document === "undefined") return;
  document.cookie = `${LOGGED_IN_COOKIE_NAME}=; Path=/; Secure; SameSite=Lax; Max-Age=0`;
}

export function initAccountSlot(slot: Element, cookieString?: string): void {
  const link = slot.querySelector("[data-account-link]");
  const label = slot.querySelector("[data-account-label]");
  if (!(link instanceof HTMLAnchorElement)) return;

  const loggedIn = hasLoggedInCookie(cookieString);
  if (loggedIn) {
    link.href = "/account/";
    link.setAttribute("aria-label", "Account");
    link.setAttribute("title", "Account");
    link.dataset.loggedIn = "true";
    if (label) label.textContent = "Account";
  } else {
    link.href = "/login/";
    link.setAttribute("aria-label", "Log in");
    link.setAttribute("title", "Log in");
    delete link.dataset.loggedIn;
    if (label) label.textContent = "Log in";
  }
}
