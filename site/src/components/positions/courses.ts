// Each course's length, as LinkedIn Learning, Hugging Face, and Microsoft Learn list it (read
// 2026-12-10: 4 hr, 3 hr, 27 min, 35 min). Kept in minutes so a
// seat's total adds up cleanly. When a provider changes a length, change it here.
import type { CourseId } from "@cs/shared";

export const COURSE_MINUTES: Readonly<Record<CourseId, number>> = {
  "linkedin-microsoft-genai": 240,
  "huggingface-mcp-unit-1": 180,
  "github-contribute-open-source": 27,
  "github-mcp-server": 35,
};

/** One course's length: "27 minutes", "3 hours", "4 hours 3 minutes", "2.5 hours". */
export function courseLength(minutes: number): string {
  if (minutes < 60) return `${minutes} minutes`;
  const whole = Math.floor(minutes / 60);
  const rem = minutes % 60;
  if (rem === 0) return `${whole} ${whole === 1 ? "hour" : "hours"}`;
  if (rem === 30) return `${whole}.5 hours`;
  return `${whole} ${whole === 1 ? "hour" : "hours"} ${rem} minutes`;
}

/** A seat's courses together, to the nearest hour: "about 10 hours". */
export function totalLength(ids: readonly CourseId[]): string {
  const hours = Math.round(ids.reduce((n, id) => n + COURSE_MINUTES[id], 0) / 60);
  return `about ${hours} ${hours === 1 ? "hour" : "hours"}`;
}
