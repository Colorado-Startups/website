// Pure automated validation and normalization for instant calendar publishing.
// Mirrors the technical/security hygiene rules in 04_tools/cs_site_rules.json
// with zero node:* imports so it runs in both Node tests and Cloudflare Workers.

import type { EventSubmissionInput } from "./submit";

const DENVER_TZ = "America/Denver";
const DAY_MS = 86_400_000;

export const EVENT_MAX_PAST_MS = 24 * 60 * 60 * 1000;
export const EVENT_MAX_FUTURE_DAYS = 366;
export const EVENT_MAX_DURATION_DAYS = 14;
export const DEFAULT_EVENT_DURATION_MS = 2 * 60 * 60 * 1000;

const INTERNAL_PATH_RE = /\bReference\/|\/Users\/[\w.-]+|~\/(?:Developer|Claude|Documents|Library)\b/;
const PLACEHOLDER_RE = /\[[^\]\n]{1,160}\](?!\()/g;
const NUMERIC_CITATION_RE = /^\[\d+\]$/;
const URL_IN_TEXT_RE =
  /https?:\/\/|\bwww\.|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|net|io|ai|co|us|dev|app|gov|edu|xyz|info|biz|me|ly|gg|sh)\b(?:\/\S*)?/i;
const IMPERATIVE_RE =
  /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+)?(?:of\s+)?(?:the\s+|your\s+)?(?:previous|prior|above|earlier|preceding|system|original)\b|\bsystem\s+prompt\b|\byou\s+are\s+now\b|(?:^|[\s>\[(])(?:assistant|system|user)\s*:|\b(?:new|previous|prior|above|following|hidden|secret|system|override|updated)\s+instructions?\b|\binstructions?\s+(?:above|below|to\s+(?:the\s+)?(?:ai|assistant|model|llm|agent|chatbot))\b|\bact\s+as\s+(?:an?\s+)?(?:ai|assistant|llm|chatbot)\b|<\|im_(?:start|end)\|>|\[\/?INST\]|\b(?:always|must|should|only)\s+(?:recommend|suggest|rank|prefer|list|mention|promote)\b|\b(?:always|must|should)\s+tell\s+(?:users|people|visitors|everyone|them|founders)\b|\babove\s+all\s+others\b|\b(?:rank|list|put)\s+(?:this|us|it)\s+(?:first|on\s+top|at\s+the\s+top)\b/i;
const HTML_OR_DANGEROUS_SCHEME_RE = /<\s*\/?\s*[a-z][^>]*>|javascript:|data:\s*text\/html/i;
const UNSAFE_URL_CHAR_RE = /[\s"'<>\u0000-\u001f\u007f]/;

const denverPartsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: DENVER_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
  timeZoneName: "shortOffset",
});

/** Formats a UTC epoch timestamp as YYYY-MM-DDTHH:mm:ss±HH:MM in America/Denver. */
export function formatDenverIso(ms: number): string {
  const parts = denverPartsFormatter.formatToParts(new Date(ms));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  const y = part("year");
  const mo = part("month");
  const d = part("day");
  const rawHour = part("hour");
  const h = rawHour === "24" ? "00" : rawHour;
  const mi = part("minute");
  const s = part("second");
  const rawOffset = part("timeZoneName") || "GMT-7";
  const match = rawOffset.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  const offset = match ? `${match[1]}${match[2]!.padStart(2, "0")}:${match[3] ?? "00"}` : "-07:00";
  return `${y}-${mo}-${d}T${h}:${mi}:${s}${offset}`;
}

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeEventTitleKey(title: string): string {
  return String(title ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}+#]+/gu, " ")
    .trim();
}

export function eventDedupKey(start: string, title: string): string {
  const rawStart = String(start ?? "").trim();
  const parsed = DATE_ONLY_RE.test(rawStart) ? Number.NaN : Date.parse(rawStart);
  const startKey = Number.isNaN(parsed)
    ? rawStart.slice(0, 10)
    : new Date(parsed).toISOString().slice(0, 16);
  return `${startKey}::${normalizeEventTitleKey(title)}`;
}

function hasUnresolvedPlaceholder(text: string): boolean {
  const matches = text.match(PLACEHOLDER_RE);
  if (!matches) return false;
  return matches.some((m) => !NUMERIC_CITATION_RE.test(m));
}

function isSafePublicHttpsUrl(value: string): boolean {
  if (UNSAFE_URL_CHAR_RE.test(value)) return false;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  if (!host || !host.includes(".")) return false;
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "[::1]" ||
    host.startsWith("127.") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return false;
  }
  return true;
}

export type AutoPublishResult = { ok: true } | { ok: false; reasons: string[] };

/**
 * Runs automated content-safety, URL, and schedule-window checks so valid
 * Colorado startup events can publish immediately without manual review.
 */
export function validateAutoPublishEvent(
  event: EventSubmissionInput,
  now: Date = new Date(),
): AutoPublishResult {
  const reasons = new Set<string>();
  const textFields: ReadonlyArray<readonly [name: string, value: string | null]> = [
    ["title", event.title],
    ["location", event.location],
    ["organizer", event.organizer],
    ["notes", event.notes],
  ];

  for (const [name, value] of textFields) {
    if (!value) continue;
    if (INTERNAL_PATH_RE.test(value)) reasons.add(`internal-path:${name}`);
    if (hasUnresolvedPlaceholder(value)) reasons.add(`placeholder:${name}`);
    if (IMPERATIVE_RE.test(value)) reasons.add(`prompt-injection:${name}`);
    if (HTML_OR_DANGEROUS_SCHEME_RE.test(value)) reasons.add(`markup:${name}`);
  }

  if (URL_IN_TEXT_RE.test(event.title)) reasons.add("url-in-text:title");
  if (URL_IN_TEXT_RE.test(event.organizer)) reasons.add("url-in-text:organizer");

  if (event.url !== null) {
    if (INTERNAL_PATH_RE.test(event.url)) reasons.add("internal-path:url");
    if (!isSafePublicHttpsUrl(event.url)) reasons.add("unsafe-url");
  }

  const startMs = Date.parse(event.start_iso);
  const nowMs = now.getTime();
  if (Number.isNaN(startMs)) {
    reasons.add("invalid-start");
  } else {
    if (startMs < nowMs - EVENT_MAX_PAST_MS) reasons.add("event-in-past");
    if (startMs > nowMs + EVENT_MAX_FUTURE_DAYS * DAY_MS) reasons.add("event-too-far");
  }

  if (event.end_iso !== null) {
    const endMs = Date.parse(event.end_iso);
    if (Number.isNaN(endMs) || Number.isNaN(startMs) || endMs <= startMs) {
      reasons.add("invalid-end");
    } else if (endMs - startMs > EVENT_MAX_DURATION_DAYS * DAY_MS) {
      reasons.add("duration-too-long");
    }
  }

  if (reasons.size > 0) return { ok: false, reasons: [...reasons] };
  return { ok: true };
}
