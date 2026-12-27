// Data for Leaderbeard's 7 individual World Impact Karma quests on homepage Band 3.
// Quest IDs match VALID_QUEST_IDS in worker/lib/auth.ts and KARMA_QUEST_BY_TARGET
// in worker/routes/fan-rate.ts.

export type KarmaQuestId =
  | "karma_startups"
  | "karma_investors"
  | "karma_angel_investors"
  | "karma_mentors"
  | "karma_sponsors"
  | "karma_economic_development"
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
    summary: "Products people love and founders with grit.",
  },
  {
    id: "karma_investors",
    label: "Investment Firms",
    title: "Rate an Investment Firm",
    href: "/investors/#rate-karma",
    rateHref: "/investors/rate/",
    summary: "Clean terms, fast answers, and real backup.",
  },
  {
    id: "karma_angel_investors",
    label: "Angel Investors",
    title: "Rate an Angel Investor",
    href: "/angel-investors/#rate-karma",
    rateHref: "/angel-investors/rate/",
    summary: "First-check believers who help without the ego.",
  },
  {
    id: "karma_mentors",
    label: "Mentors",
    title: "Rate a Mentor",
    href: "/mentors/#rate-karma",
    rateHref: "/mentors/rate/",
    summary: "No-strings advice that gets founders unstuck fast.",
  },
  {
    id: "karma_sponsors",
    label: "Sponsors",
    title: "Rate a Sponsor",
    href: "/sponsors/#rate-karma",
    rateHref: "/sponsor-leaderboard/rate/",
    summary: "Real perks and backing with zero spam.",
  },
  {
    id: "karma_economic_development",
    label: "Econ Dev & SBDC",
    title: "Rate an Econ Dev / SBDC Org",
    href: "/economic-development/#rate-karma",
    rateHref: "/economic-development/rate/",
    summary: "Low red tape, real grants, statewide reach.",
  },
  {
    id: "karma_contributors",
    label: "Contributors",
    title: "Rate a Contributor",
    href: "/contributors/#rate-karma",
    rateHref: "/contributors/rate/",
    summary: "Clean code, helpful reviews, and open-source heart.",
  },
];
