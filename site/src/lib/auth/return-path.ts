// Pure same-origin return-path validator shared between /login/, /account/,
// RatingForm, and OAuth/auth Worker routes. Zero DOM dependencies.

export const SAFE_RETURN_PATH_PREFIXES = [
  "/leaderboard/rate/",
  "/investors/rate/",
  "/angel-investors/rate/",
  "/contributors/rate/",
  "/sponsor-leaderboard/rate/",
  "/mentors/rate/",
  "/economic-development/rate/",
  "/join/slack/",
  "/newsletter/",
  "/connect/",
  "/directory/",
  "/ecosystem-canvas/suggest/",
  "/event-calendar/",
  "/event-calendar/submit/",
  "/account/",
  "/oauth/authorize/",
] as const;

export const SAFE_RETURN_EXACT_PATHS = ["/#join", "/agents/#mcp-servers"] as const;

const CANONICAL_ORIGIN = "https://coloradostartups.org";
const DEFAULT_MAX_RETURN_PATH_LENGTH = 512;
const OAUTH_AUTHORIZE_MAX_RETURN_PATH_LENGTH = 2048;

export function sanitizeReturnPath(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const maxLen = trimmed.startsWith("/oauth/authorize/")
    ? OAUTH_AUTHORIZE_MAX_RETURN_PATH_LENGTH
    : DEFAULT_MAX_RETURN_PATH_LENGTH;
  if (
    trimmed.length === 0 ||
    trimmed.length > maxLen ||
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, CANONICAL_ORIGIN);
  } catch {
    return null;
  }
  if (parsed.origin !== CANONICAL_ORIGIN) return null;
  const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
  if (
    !SAFE_RETURN_PATH_PREFIXES.some((prefix) => parsed.pathname.startsWith(prefix)) &&
    !(SAFE_RETURN_EXACT_PATHS as readonly string[]).includes(normalized)
  ) {
    return null;
  }

  return normalized;
}
