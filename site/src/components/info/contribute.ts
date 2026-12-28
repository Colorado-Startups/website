// The /contribute/ page, as data, so the page and its tests read one copy.
// Open-source plan (#552): the page explains how ideas flow, how to run the
// site, how AI review works and that merges deploy directly to coloradostartups.org. Its copy says
// "contributor" (decision 44).
//
// CONTRIBUTE_LIVE turned on on 2026-11-12, when this public repo opened to
// contributors. Off, the route builds no page.
import openPerks from "../../../../data/perks/open-perks.json";
import { ACTIVE_PUBLIC_REPO_COUNT, ALL_PUBLIC_REPOS_GROUPS } from "../../lib/open-source/repos";

/** The page is live: the repo is public and takes contributions. */
export const CONTRIBUTE_LIVE = true;

/** The route's static paths: the one /contribute/ page when live, none when not. */
export function contributePaths(live: boolean): { params: { path: undefined } }[] {
  return live ? [{ params: { path: undefined } }] : [];
}

/** The public repo. */
export const REPO_URL = "https://github.com/Colorado-Startups/website";
export const DISCUSSIONS_URL = `${REPO_URL}/discussions/categories/ideas`;
export const GOOD_FIRST_ISSUES_URL = `${REPO_URL}/labels/good%20first%20issue`;
export const CONTRIBUTING_URL = `${REPO_URL}/blob/main/CONTRIBUTING.md`;
export const REGIONS_OPT_IN_URL = `${REPO_URL}/blob/main/data/contributor-leaderboard/regions.yaml`;
export const GITHUB_SPONSORS_URL = "https://github.com/sponsors/Colorado-Startups";

export const CONTRIBUTE_REPO_COUNT = ACTIVE_PUBLIC_REPO_COUNT;

export const CONTRIBUTE_INTRO =
  `Colorado Startups is built by the startup community. Contribute with or without coding across our ${ACTIVE_PUBLIC_REPO_COUNT} active public open-source repos, opt in to Region Games, earn +25 Sparks karma per merged PR (via Guildalf, a Hero Agent), and get recognized on the Contributor Leaderboard.`;

export interface RepoGroup {
  group: string;
  repos: { name: string; repoUrl: string; boardUrl?: string; role: string }[];
}

export const OPEN_SOURCE_REPOS: RepoGroup[] = ALL_PUBLIC_REPOS_GROUPS.map((section) => ({
  group: section.group,
  repos: section.repos.map((r) => {
    if (r.name === "perks") {
      return {
        ...r,
        role: `${openPerks.length} open perks on /perks/ & /startup-credits/ (from 52 total programs in Colorado-Startups/perks)`,
      };
    }
    return { ...r };
  }),
}));

export const NO_CODE_PATHS = [
  {
    title: "Web forms (no GitHub needed)",
    body: "Suggest a Startup Resource, submit an event, or nominate and rate entries across all 7 leaderboards directly on coloradostartups.org.",
    href: "/ecosystem-canvas/suggest/",
    label: "Suggest a resource",
  },
  {
    title: "GitHub web editor & Discussions",
    body: "Share ideas in Discussions, claim a good first issue, or edit YAML and Markdown files right inside your browser on GitHub.",
    href: DISCUSSIONS_URL,
    label: "Share an idea",
  },
  {
    title: "AI-assisted pull requests",
    body: "Connect your AI desktop app to coloradostartups.org/mcp to search open data, inspect repos, and help draft clean pull requests.",
    href: "/connect/",
    label: "Connect your AI",
  },
] as const;

export const REGION_GAMES_OPT_IN_SNIPPET = `contributors:
  - id: your-github-handle
    login: your-github-handle
    region: photon-mountain
    note: "Optional short public note."`;

export interface FlowStep {
  title: string;
  body: string;
}

/** How an idea reaches the live site, in order. */
export const FLOW: FlowStep[] = [
  { title: "Share the idea", body: "Start a discussion in Ideas. Say who it helps and what they do today." },
  { title: "It becomes an issue", body: "An accepted idea becomes an issue anyone can pick up." },
  { title: "Open a pull request", body: "Fork the repo, make one change with a test, and open a pull request." },
  {
    title: "Checks and AI review",
    body: "Tests run, and an independent AI agent reviews the code and its security. Agents never approve a pull request.",
  },
  { title: "Live on merge", body: "Once checks and an independent AI review pass, a merge to main deploys straight to coloradostartups.org." },
];

/** The three commands that run the site locally. */
export const RUN_COMMANDS = ["npm install", "git config core.hooksPath .githooks", "npm run dev"] as const;

export interface ReviewRow {
  change: string;
  merges: string;
}

/** Who merges which change (04_tools/merge_policy.json is the one definition). */
export const REVIEW_ROWS: ReviewRow[] = [
  {
    change: "Site content: events, regions, resources, positions, dispatches and credits",
    merges: "An AI agent merges it, once the checks and an independent AI review pass",
  },
  {
    change: "Code, styles, tests, dependencies, build settings, CI, gates, team data, art and the repo's own rules",
    merges: "An AI agent rebuilds the change in its own pull request, with you credited as co-author",
  },
];
