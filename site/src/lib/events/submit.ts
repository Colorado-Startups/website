// The public event submission form's fields and parser. Pure and
// runtime-agnostic: it unit-tests in plain Node and runs in the Worker.

import { REGION_IDS } from "@cs/shared";

export const EVENT_SUBMIT_FIELDS = {
  title: "title",
  startIso: "start_iso",
  endIso: "end_iso",
  location: "location",
  url: "url",
  organizer: "organizer",
  region: "region",
  notes: "notes",
  submitterEmail: "submitter_email",
} as const;

export const EVENT_SUBMIT_PATH = "/event-calendar/submit/";
export const EVENT_SUBMIT_THANKS_PATH = "/event-calendar/submit/thanks/";
export const EVENT_SUBMIT_RETURN_PATHS = [EVENT_SUBMIT_PATH, "/event-calendar/"] as const;

const F = EVENT_SUBMIT_FIELDS;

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

const DENVER_TZ = "America/Denver";
const OFFSET_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

function denverOffset(utcMs: number): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: DENVER_TZ, timeZoneName: "shortOffset" }).formatToParts(new Date(utcMs));
  const raw = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT-7";
  const match = raw.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!match) return "-07:00";
  return `${match[1]}${match[2]!.padStart(2, "0")}:${match[3] ?? "00"}`;
}

/** Normalize an offset-bearing ISO timestamp or a Denver wall-clock datetime-local value. */
export function normalizeEventInstant(value: string): string | null {
  if (OFFSET_RE.test(value) && !Number.isNaN(Date.parse(value))) return value;
  const m = value.match(LOCAL_RE);
  if (!m) return null;
  const [, y, mo, d, h, mi, s = "00"] = m;
  const approxUtc = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h) + 7, Number(mi), Number(s));
  const offset = denverOffset(approxUtc);
  const candidate = `${y}-${mo}-${d}T${h}:${mi}:${s}${offset}`;
  const parsed = Date.parse(candidate);
  if (Number.isNaN(parsed)) return null;
  const refinedOffset = denverOffset(parsed);
  const finalValue = `${y}-${mo}-${d}T${h}:${mi}:${s}${refinedOffset}`;
  return Number.isNaN(Date.parse(finalValue)) ? null : finalValue;
}

export interface EventSubmissionInput {
  title: string;
  start_iso: string;
  end_iso: string | null;
  location: string | null;
  url: string | null;
  organizer: string;
  region: string;
  notes: string | null;
  submitter_email: string | null;
}

export type EventSubmissionParse = { ok: true; data: EventSubmissionInput } | { ok: false; fields: string[] };

export function parseEventSubmissionForm(form: FormData): EventSubmissionParse {
  const notes = longText(form, F.notes);
  const email = optionalLine(form, F.submitterEmail);
  const rawStart = line(form, F.startIso);
  const rawEnd = optionalLine(form, F.endIso);
  const startIso = normalizeEventInstant(rawStart);
  const endIso = rawEnd === null ? null : normalizeEventInstant(rawEnd);
  const data: EventSubmissionInput = {
    title: line(form, F.title),
    start_iso: startIso ?? rawStart,
    end_iso: endIso ?? rawEnd,
    location: optionalLine(form, F.location),
    url: optionalLine(form, F.url),
    organizer: line(form, F.organizer),
    region: line(form, F.region),
    notes: notes ? notes : null,
    submitter_email: email ? email.toLowerCase() : null,
  };
  const fields: string[] = [];
  if (data.title.length < 1 || data.title.length > 160) fields.push(F.title);
  if (!startIso) fields.push(F.startIso);
  if (rawEnd !== null && (!endIso || !startIso || Date.parse(endIso) <= Date.parse(startIso))) {
    fields.push(F.endIso);
  }
  if (data.location !== null && data.location.length > 160) fields.push(F.location);
  if (data.url !== null) {
    try {
      if (new URL(data.url).protocol !== "https:" || data.url.length > 2048) fields.push(F.url);
    } catch {
      fields.push(F.url);
    }
  }
  if (data.organizer.length < 1 || data.organizer.length > 160) fields.push(F.organizer);
  if (![...REGION_IDS, "elsewhere", "statewide"].includes(data.region)) fields.push(F.region);
  if (data.notes !== null && data.notes.length > 2000) fields.push(F.notes);
  if (data.submitter_email !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.submitter_email)) {
    fields.push(F.submitterEmail);
  }
  if (fields.length > 0) return { ok: false, fields: [...new Set(fields)] };
  return { ok: true, data };
}
