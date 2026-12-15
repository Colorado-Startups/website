// Shared form parsing helpers for sponsor and mentor rolling private intake.

import * as z from "zod";

import { isColoradoCounty } from "./counties";

export const NOMINATION_PATTERNS = {
  usd: "^\\$?[0-9,]+(?:\\.\\d{1,2})?$",
  hours: "^[0-9,]+(?:\\.\\d{1,2})?$",
  website: "^(?:https?://)?[a-z0-9.-]+\\.[a-z]{2,}(?:/.*)?$",
} as const;

export function cleanText(form: FormData, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v.replace(/[\r\n]+/g, " ").trim() : "";
}

export function isChecked(form: FormData, name: string): boolean {
  return cleanText(form, name).length > 0;
}

export function parseWholeNumber(raw: string): number {
  const cleaned = raw.replace(/[\s,]/g, "");
  return /^\d+$/.test(cleaned) ? Number(cleaned) : Number.NaN;
}

export function parseNonNegativeNumber(raw: string): number {
  const cleaned = raw.replace(/[\s,$]/g, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return Number.NaN;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : Number.NaN;
}

export type StructuredParse<T> = { ok: true; data: T } | { ok: false; fields: string[] };

export function validateColoradoNomination<T>(
  schema: z.ZodType<T>,
  candidate: Record<string, unknown>,
  hqCounty: string,
  baseYear: number,
): StructuredParse<T> {
  const parsed = schema.safeParse(candidate);
  const fields = parsed.success ? [] : parsed.error.issues.map((issue) => String(issue.path[0] ?? "form"));
  if (!isColoradoCounty(hqCounty)) fields.push("hq_county");
  if (baseYear > new Date().getUTCFullYear()) fields.push("base_year");
  if (!parsed.success || fields.length > 0) return { ok: false, fields: [...new Set(fields)] };
  return { ok: true, data: parsed.data };
}
