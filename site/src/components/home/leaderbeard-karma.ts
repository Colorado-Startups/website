// Data for Leaderbeard's 5 individual World Impact Karma quests on homepage Band 3.
// Quest IDs match VALID_QUEST_IDS in worker/lib/auth.ts and KARMA_QUEST_BY_TARGET
// in worker/routes/fan-rate.ts.

export type KarmaQuestId =
  | "karma_startups"
  | "karma_investors"
  | "karma_mentors"
  | "karma_sponsors"
  | "karma_contributors";

export interface KarmaQuestItem {
  id: KarmaQuestId;
  label: string;
  title: string;
  href: string;
  rateHref: string;
  summary: string;
}

export const KARMA_QUESTS: readonly KarmaQuestItem[] = [
  {
    id: "karma_startups",
    label: "Startups",
    title: "Rate a Startup",
    href: "/startups/#rate-karma",
    rateHref: "/leaderboard/rate/",
    summary: "Score 7 World Impact Karma criteria for a Colorado startup. Bayesian ranking opens at N >= 5.",
  },
  {
    id: "karma_investors",
    label: "Investment Firms",
    title: "Rate an Investment Firm",
    href: "/investors/#rate-karma",
    rateHref: "/investors/rate/",
    summary: "Share founder karma feedback on an active Colorado investment firm across 7 weighted criteria.",
  },
  {
    id: "karma_mentors",
    label: "Mentors",
    title: "Rate a Mentor",
    href: "/mentors/#rate-karma",
    rateHref: "/mentors/rate/",
    summary: "Score Colorado mentor programs and advisory centers that help founders move faster.",
  },
  {
    id: "karma_sponsors",
    label: "Sponsors",
    title: "Rate a Sponsor",
    href: "/sponsors/#rate-karma",
    rateHref: "/sponsor-leaderboard/rate/",
    summary: "Rate community sponsors backing Colorado founder programs and events with Impact Karma.",
  },
  {
    id: "karma_contributors",
    label: "Contributors",
    title: "Rate a Contributor",
    href: "/contributors/#rate-karma",
    rateHref: "/contributors/rate/",
    summary: "Recognize open-source builders shipping across Colorado Startups repositories.",
  },
];
