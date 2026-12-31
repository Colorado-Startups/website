// Pure parser and validator for recurring calendar feed submissions
// (/event-calendar/submit/#recurring-feed). Zero node:* imports so it runs in
// both Node unit tests and Cloudflare Workers.

import { REGION_IDS } from "@cs/shared";

export const EVENT_SOURCE_FIELDS = {
  name: "name",
  url: "url",
  feedUrl: "feed_url",
  kind: "kind",
  region: "region",
  notes: "notes",
  submitterEmail: "submitter_email",
} as const;

export const EVENT_SOURCE_KINDS = ["luma", "meetup", "ics", "web"] as const;
export type EventSourceKind = (typeof EVENT_SOURCE_KINDS)[number];

export const EVENT_SOURCE_SUBMIT_PATH = "/event-calendar/submit/#recurring-feed";
export const EVENT_SOURCE_FORM_PATH = "/event-calendar/submit/";
export const EVENT_SOURCE_THANKS_PATH = "/event-calendar/submit/thanks/?kind=feed";
export const EVENT_SOURCE_RETURN_PATHS = [
  EVENT_SOURCE_FORM_PATH,
  EVENT_SOURCE_SUBMIT_PATH,
  "/event-calendar/",
] as const;

const F = EVENT_SOURCE_FIELDS;
const VALID_KINDS = new Set<string>(EVENT_SOURCE_KINDS);
const VALID_REGIONS = new Set<string>([...REGION_IDS, "statewide"]);

const INTERNAL_PATH_RE = /\bReference\/|\/Users\/[\w.-]+|~\/(?:Developer|Claude|Documents|Library)\b/;
const PLACEHOLDER_RE = /\[[^\]\n]{1,160}\](?!\()/g;
const NUMERIC_CITATION_RE = /^\[\d+\]$/;
const URL_IN_TEXT_RE =
  /https?:\/\/|\bwww\.|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|net|io|ai|co|us|dev|app|gov|edu|xyz|info|biz|me|ly|gg|sh)\b(?:\/\S*)?/i;
const IMPERATIVE_RE =
  /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+)?(?:of\s+)?(?:the\s+|your\s+)?(?:previous|prior|above|earlier|preceding|system|original)\b|\bsystem\s+prompt\b|\byou\s+are\s+now\b|(?:^|[\s>\[(])(?:assistant|system|user)\s*:|\b(?:new|previous|prior|above|following|hidden|secret|system|override|updated)\s+instructions?\b|\binstructions?\s+(?:above|below|to\s+(?:the\s+)?(?:ai|assistant|model|llm|agent|chatbot))\b|\bact\s+as\s+(?:an?\s+)?(?:ai|assistant|llm|chatbot)\b|<\|im_(?:start|end)\|>|\[\/?INST\]/i;
const HTML_OR_DANGEROUS_SCHEME_RE = /<\s*\/?\s*[a-z][^>]*>|javascript:|data:\s*text\/html/i;
const UNSAFE_URL_CHAR_RE = /[\s"'<>\u0000-\u001f\u007f]/;
const IPV4_LITERAL_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function line(form: FormData, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v.replace(/[\r\n]+/g, " ").trim() : "";
}

function longText(form: FormData, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim() : "";
}

function optionalLine(form: FormData, name: string): string | null {
  const value = line(form, name);
  return value ? value : null;
}

function hasUnresolvedPlaceholder(text: string): boolean {
  const matches = text.match(PLACEHOLDER_RE);
  if (!matches) return false;
  return matches.some((m) => !NUMERIC_CITATION_RE.test(m));
}

function hasUnsafeText(text: string): boolean {
  return (
    INTERNAL_PATH_RE.test(text) ||
    hasUnresolvedPlaceholder(text) ||
    IMPERATIVE_RE.test(text) ||
    HTML_OR_DANGEROUS_SCHEME_RE.test(text)
  );
}

/** True only for public, credential-free HTTPS URLs (no localhost, IP literals, or private domains). */
export function isSafePublicSourceUrl(raw: string): boolean {
  if (!raw || raw.length > 2048 || UNSAFE_URL_CHAR_RE.test(raw)) return false;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port !== "") return false;
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  if (!host || !host.includes(".")) return false;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return false;
  }
  if (host.startsWith("[") || host.endsWith("]")) return false;
  const ipv4 = IPV4_LITERAL_RE.exec(host);
  if (ipv4) return false;
  return true;
}

/** Normalizes a public HTTPS URL for duplicate checks (lowercase host, trimmed trailing slash). */
export function normalizeSourceUrlKey(raw: string): string {
  try {
    const parsed = new URL(raw.trim());
    parsed.hash = "";
    const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    return `${parsed.protocol}//${parsed.hostname.toLowerCase().replace(/\.+$/, "")}${pathname}${parsed.search}`;
  } catch {
    return raw.trim().toLowerCase().replace(/\/+$/, "");
  }
}

export interface EventSourceSubmissionInput {
  name: string;
  url: string;
  feed_url: string | null;
  kind: EventSourceKind;
  region: string;
  notes: string | null;
  submitter_email: string | null;
}

export type EventSourceSubmissionParse =
  | { ok: true; data: EventSourceSubmissionInput }
  | { ok: false; fields: string[] };

/** Validates recurring calendar feed form fields and returns canonical values. */
export function parseEventSourceForm(form: FormData): EventSourceSubmissionParse {
  const name = line(form, F.name);
  const url = line(form, F.url);
  const feedUrl = optionalLine(form, F.feedUrl);
  const kind = line(form, F.kind).toLowerCase();
  const region = line(form, F.region).toLowerCase();
  const notesRaw = longText(form, F.notes);
  const notes = notesRaw ? notesRaw : null;
  const emailRaw = optionalLine(form, F.submitterEmail);
  const submitterEmail = emailRaw ? emailRaw.toLowerCase() : null;

  const fields: string[] = [];

  if (name.length < 2 || name.length > 120 || URL_IN_TEXT_RE.test(name) || hasUnsafeText(name)) {
    fields.push(F.name);
  }
  if (!isSafePublicSourceUrl(url)) {
    fields.push(F.url);
  }
  if (feedUrl !== null && !isSafePublicSourceUrl(feedUrl)) {
    fields.push(F.feedUrl);
  }
  if (!VALID_KINDS.has(kind)) {
    fields.push(F.kind);
  }
  if (kind === "ics" && !feedUrl) {
    fields.push(F.feedUrl);
  }
  if (!VALID_REGIONS.has(region)) {
    fields.push(F.region);
  }
  if (notes !== null && (notes.length > 2000 || hasUnsafeText(notes))) {
    fields.push(F.notes);
  }
  if (submitterEmail !== null && !EMAIL_RE.test(submitterEmail)) {
    fields.push(F.submitterEmail);
  }

  if (fields.length > 0) return { ok: false, fields: [...new Set(fields)] };

  return {
    ok: true,
    data: {
      name,
      url: new URL(url).href,
      feed_url: feedUrl ? new URL(feedUrl).href : null,
      kind: kind as EventSourceKind,
      region,
      notes,
      submitter_email: submitterEmail,
    },
  };
}

/** Exact region dropdown labels in Colorado-Startups/events/.github/ISSUE_TEMPLATE/add-source.yml. */
const ADD_SOURCE_REGION_LABELS: Readonly<Record<string, string>> = {
  "photon-mountain": "photon-mountain (Boulder, Golden, Arvada, Denver)",
  "fluxon-ridge": "fluxon-ridge (Colorado Springs, Fountain)",
  "plasma-prairie": "plasma-prairie (Fort Collins, Loveland, Windsor)",
  "neuron-basin": "neuron-basin (Aurora: Fitzsimons / CU Anschutz)",
  "graviton-upland": "graviton-upland (Centennial, Englewood, Lone Tree, Aurora Airport / DIA corridor)",
  "therma-mesa": "therma-mesa (Durango, Cortez, Pagosa Springs, Telluride, Southwest Colorado)",
  "zeolite-plateau": "zeolite-plateau (Grand Junction, Fruita, Palisade, Western Slope)",
  statewide: "statewide",
};

/**
 * Builds a pre-filled Colorado-Startups/events GitHub issue link with strictly
 * public fields (never includes submitter_email or private notes).
 */
export function buildAddSourceIssueUrl(
  input: Pick<EventSourceSubmissionInput, "name" | "url" | "feed_url" | "kind" | "region">,
): string {
  const params = new URLSearchParams({
    template: "add-source.yml",
    title: `[source]: ${input.name}`,
    name: input.name,
    url: input.url,
    kind: input.kind,
    region: ADD_SOURCE_REGION_LABELS[input.region] ?? "statewide",
  });
  if (input.feed_url) params.set("feed_url", input.feed_url);
  return `https://github.com/Colorado-Startups/events/issues/new?${params.toString()}`;
}
