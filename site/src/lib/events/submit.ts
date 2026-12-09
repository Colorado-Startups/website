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

function validInstant(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/.test(value) && !Number.isNaN(Date.parse(value));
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
  const data: EventSubmissionInput = {
    title: line(form, F.title),
    start_iso: line(form, F.startIso),
    end_iso: optionalLine(form, F.endIso),
    location: optionalLine(form, F.location),
    url: optionalLine(form, F.url),
    organizer: line(form, F.organizer),
    region: line(form, F.region),
    notes: notes ? notes : null,
    submitter_email: email ? email.toLowerCase() : null,
  };
  const fields: string[] = [];
  if (data.title.length < 1 || data.title.length > 160) fields.push(F.title);
  if (!validInstant(data.start_iso)) fields.push(F.startIso);
  if (data.end_iso !== null && (!validInstant(data.end_iso) || Date.parse(data.end_iso) <= Date.parse(data.start_iso))) {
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
