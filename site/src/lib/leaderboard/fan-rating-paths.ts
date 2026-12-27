// Zod-free fan-rating route helpers shared by client bundles and Worker routes.
// Kept separate from fan-rating.ts so client scripts never pull @cs/shared/zod.

import type { FanRatingTargetType } from "@cs/shared";

export const FAN_RATE_STARTUP_PATH = "/leaderboard/rate/";
export const FAN_RATE_INVESTOR_PATH = "/investors/rate/";
export const FAN_RATE_ANGEL_INVESTOR_PATH = "/angel-investors/rate/";
export const FAN_RATE_SPONSOR_PATH = "/sponsor-leaderboard/rate/";
export const FAN_RATE_MENTOR_PATH = "/mentors/rate/";
export const FAN_RATE_ECON_DEV_PATH = "/economic-development/rate/";
export const FAN_RATE_CONTRIBUTOR_PATH = "/contributors/rate/";

export const FAN_RATE_PATHS: Record<FanRatingTargetType, string> = {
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
