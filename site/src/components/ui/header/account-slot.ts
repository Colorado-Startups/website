// Client helper for the compact header Log in / Account control and
// cs_logged_in=1 gating across /login/ and /account/. Zero network calls:
// anonymous visitors never trigger /api/auth/me or any Worker call.

const LOGGED_IN_COOKIE_NAME = "cs_logged_in";
export const AUTH_STATE_EVENT = "cs:auth-state";

const boundSlots = new WeakSet<Element>();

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
  if (typeof document !== "undefined") {
    document.cookie = `${LOGGED_IN_COOKIE_NAME}=; Path=/; Secure; SameSite=Lax; Max-Age=0`;
  }
  if (typeof window !== "undefined" && typeof CustomEvent === "function") {
    window.dispatchEvent(new CustomEvent(AUTH_STATE_EVENT, { detail: { loggedIn: false } }));
  }
}

export function initAccountSlot(slot: Element, cookieString?: string): void {
  const link = slot.querySelector("[data-account-link]");
  const label = slot.querySelector("[data-account-label]");
  if (!(link instanceof HTMLAnchorElement)) return;

  const findJoinBtn = (): HTMLElement | null => {
    const inHeader = slot.closest("header")?.querySelector("[data-header-join]");
    if (inHeader instanceof HTMLElement) return inHeader;
    const docJoin = slot.ownerDocument?.querySelector("header [data-header-join]");
    return docJoin instanceof HTMLElement ? docJoin : null;
  };

  const syncSlot = (loggedIn: boolean) => {
    const joinBtn = findJoinBtn();
    if (loggedIn) {
      link.href = "/account/";
      link.setAttribute("aria-label", "Account");
      link.setAttribute("title", "Account");
      link.dataset.loggedIn = "true";
      link.classList.remove("btn--stone");
      link.classList.add("btn--gold", "account-slot__link--primary");
      if (label) label.textContent = "Account";
      if (joinBtn) joinBtn.hidden = true;
    } else {
      link.href = "/login/";
      link.setAttribute("aria-label", "Log in");
      link.setAttribute("title", "Log in");
      delete link.dataset.loggedIn;
      link.classList.remove("btn--gold", "account-slot__link--primary");
      link.classList.add("btn--stone");
      if (label) label.textContent = "Log in";
      if (joinBtn) joinBtn.hidden = false;
    }
  };

  syncSlot(hasLoggedInCookie(cookieString));

  if (cookieString === undefined && typeof window !== "undefined" && !boundSlots.has(slot)) {
    boundSlots.add(slot);
    window.addEventListener(AUTH_STATE_EVENT, (event) => {
      const detail = (event as CustomEvent<{ loggedIn?: boolean }>).detail;
      syncSlot(typeof detail?.loggedIn === "boolean" ? detail.loggedIn : hasLoggedInCookie());
    });
  }
}
