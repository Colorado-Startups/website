// Fan favorite rating form parsing for account-gated Karma ratings.

import {
  criteriaFor,
  FAN_RATING_MAX,
  FAN_RATING_MIN,
  FAN_RATING_TARGET_TYPES,
  type FanRatingSubmission,
  FanRatingSubmissionSchema,
  type FanRatingTargetType,
  weightedScore,
} from "@cs/shared";

export const FAN_RATE_FIELDS = {
  targetType: "target_type",
  targetId: "target_id",
  raterEmail: "rater_email",
  note: "note",
} as const;

export const FAN_RATINGS_EDITION = "2026";
export const FAN_RATE_STARTUP_PATH = "/leaderboard/rate/";
export const FAN_RATE_INVESTOR_PATH = "/investors/rate/";
export const FAN_RATE_ANGEL_INVESTOR_PATH = "/angel-investors/rate/";
export const FAN_RATE_SPONSOR_PATH = "/sponsor-leaderboard/rate/";
export const FAN_RATE_MENTOR_PATH = "/mentors/rate/";
export const FAN_RATE_ECON_DEV_PATH = "/economic-development/rate/";
export const FAN_RATE_CONTRIBUTOR_PATH = "/contributors/rate/";

const FAN_RATE_PATHS: Record<FanRatingTargetType, string> = {
  startup: FAN_RATE_STARTUP_PATH,
  investor: FAN_RATE_INVESTOR_PATH,
  "angel-investor": FAN_RATE_ANGEL_INVESTOR_PATH,
  sponsor: FAN_RATE_SPONSOR_PATH,
  mentor: FAN_RATE_MENTOR_PATH,
  "economic-development": FAN_RATE_ECON_DEV_PATH,
  contributor: FAN_RATE_CONTRIBUTOR_PATH,
};

export function fanRatePathFor(targetType: unknown): string {
  if (typeof targetType === "string" && Object.hasOwn(FAN_RATE_PATHS, targetType)) {
    return FAN_RATE_PATHS[targetType as FanRatingTargetType];
  }
  return FAN_RATE_STARTUP_PATH;
}

const F = FAN_RATE_FIELDS;

function text(form: FormData, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
}

function noteText(form: FormData, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim() : "";
}

export type FanRatingParse =
  | { ok: true; data: { submission: FanRatingSubmission; raterEmail: string; weightedScore: number } }
  | { ok: false; fields: string[] };

export function parseFanRatingForm(form: FormData, opts: { requireEmail?: boolean } = {}): FanRatingParse {
  const requireEmail = opts.requireEmail ?? true;
  const targetType = text(form, F.targetType);
  const ratings: Record<string, number> = {};
  const fields: string[] = [];
  const validTarget = (FAN_RATING_TARGET_TYPES as readonly string[]).includes(targetType);
  if (!validTarget) fields.push(F.targetType);

  if (validTarget) {
    for (const criterion of criteriaFor(targetType as FanRatingTargetType)) {
      const rawScore = text(form, criterion.id);
      const score = /^[1-5]$/.test(rawScore) ? Number(rawScore) : Number.NaN;
      ratings[criterion.id] = score;
      if (!Number.isInteger(score) || score < FAN_RATING_MIN || score > FAN_RATING_MAX) fields.push(criterion.id);
    }
  }

  const note = noteText(form, F.note);
  const candidate = {
    target_type: targetType,
    target_id: text(form, F.targetId),
    ratings,
    ...(note ? { comment: note } : {}),
  };
  const parsed = FanRatingSubmissionSchema.safeParse(candidate);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const first = issue.path[0];
      if (first === "ratings" && validTarget) {
        for (const criterion of criteriaFor(targetType as FanRatingTargetType)) {
          if (!fields.includes(criterion.id)) fields.push(criterion.id);
        }
      } else {
        fields.push(String(first ?? "form"));
      }
    }
  }
  const raterEmail = requireEmail ? text(form, F.raterEmail).toLowerCase() : "";
  if (requireEmail && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raterEmail) || raterEmail.length > 254)) fields.push(F.raterEmail);
  if (fields.length > 0) return { ok: false, fields: [...new Set(fields)] };
  return {
    ok: true,
    data: {
      submission: parsed.data!,
      raterEmail,
      weightedScore: weightedScore(criteriaFor(parsed.data!.target_type), parsed.data!.ratings),
    },
  };
}
