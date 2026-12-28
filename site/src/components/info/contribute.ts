// The /contribute/ page, as data, so the page and its tests read one copy.
// Open-source plan (#552): the page explains how ideas flow, how to run the
// site, how AI review works and that merges deploy directly to coloradostartups.org. Its copy says
// "contributor" (decision 44).
//
// CONTRIBUTE_LIVE turned on on 2026-11-12, when this public repo opened to
// contributors. Off, the route builds no page.
import openPerks from "../../../../data/perks/open-perks.json";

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

export const CONTRIBUTE_INTRO =
  "Colorado Startups is built by the startup community. Pick an issue, improve code or public data across our 24 listed open-source repos, earn +25 Sparks karma per merged PR (via Guildalf), and get recognized on the Contributor Leaderboard.";

export interface RepoGroup {
  group: string;
  repos: { name: string; repoUrl: string; boardUrl?: string; role: string }[];
}

export const OPEN_SOURCE_REPOS: RepoGroup[] = [
  {
    group: "Website & Core",
    repos: [
      { name: "website", repoUrl: "https://github.com/Colorado-Startups/website", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/13", role: "Public site, 7 regional Workers, /mcp umbrella" },
      { name: "brand", repoUrl: "https://github.com/Colorado-Startups/brand", role: "Brand v5 tokens, crests, and art pipeline" },
    ],
  },
  {
    group: "Guild & Community",
    repos: [
      { name: "guild", repoUrl: "https://github.com/Colorado-Startups/guild", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/34", role: "Colorado Startups Founders Guild config & deployment" },
      { name: "guildalf", repoUrl: "https://github.com/Colorado-Startups/guildalf", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/30", role: "Open-source Guild engine (L0 to L5, Sparks, D1)" },
    ],
  },
  {
    group: "Leaderboards & Engine",
    repos: [
      { name: "leaderbeard", repoUrl: "https://github.com/Colorado-Startups/leaderbeard", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/38", role: "Dual-pillar leaderboard engine" },
      { name: "startup-leaderboard", repoUrl: "https://github.com/Colorado-Startups/startup-leaderboard", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/22", role: "115 Colorado startups and economic activity schema" },
      { name: "investor-leaderboard", repoUrl: "https://github.com/Colorado-Startups/investor-leaderboard", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/23", role: "107 Colorado investor firms and rubric" },
      { name: "sponsor-leaderboard", repoUrl: "https://github.com/Colorado-Startups/sponsor-leaderboard", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/40", role: "27 Colorado community sponsors and rubric" },
      { name: "mentor-leaderboard", repoUrl: "https://github.com/Colorado-Startups/mentor-leaderboard", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/44", role: "14 Colorado mentor programs and hours schema" },
    ],
  },
  {
    group: "Resources, Events & Perks",
    repos: [
      { name: "resources", repoUrl: "https://github.com/Colorado-Startups/resources", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/21", role: "Colorado Startup Resources catalog (758 active)" },
      { name: "events", repoUrl: "https://github.com/Colorado-Startups/events", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/20", role: "Colorado startup events aggregator & ICS feeds" },
      { name: "perks", repoUrl: "https://github.com/Colorado-Startups/perks", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/16", role: `${openPerks.length} open perks on /perks/ & /startup-credits/ (from 52 total programs in Colorado-Startups/perks)` },
    ],
  },
  {
    group: "Colympus & Engines",
    repos: [
      { name: "colympus", repoUrl: "https://github.com/Colorado-Startups/colympus", role: "Desktop coworking app uniting 10 Hero Agents" },
      { name: "webseidon", repoUrl: "https://github.com/Colorado-Startups/webseidon", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/28", role: "3D map, site compiler, and security engine" },
      { name: "resourzeus", repoUrl: "https://github.com/Colorado-Startups/resourzeus", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/41", role: "Open-source resource directory engine" },
      { name: "calendriel", repoUrl: "https://github.com/Colorado-Startups/calendriel", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/36", role: "Open-source event calendar engine" },
      { name: "perkules", repoUrl: "https://github.com/Colorado-Startups/perkules", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/32", role: "Open-source perks hub engine" },
    ],
  },
  {
    group: "7 Colorado Regions",
    repos: [
      { name: "photon-mountain", repoUrl: "https://github.com/Colorado-Startups/photon-mountain", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/7", role: "Boulder, Golden, Arvada, and Denver" },
      { name: "neuron-basin", repoUrl: "https://github.com/Colorado-Startups/neuron-basin", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/24", role: "Aurora, Glendale, and Cherry Hills Village" },
      { name: "fluxon-ridge", repoUrl: "https://github.com/Colorado-Startups/fluxon-ridge", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/11", role: "Colorado Springs and Fountain" },
      { name: "plasma-prairie", repoUrl: "https://github.com/Colorado-Startups/plasma-prairie", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/8", role: "Fort Collins, Loveland, Windsor, and Greeley" },
      { name: "graviton-upland", repoUrl: "https://github.com/Colorado-Startups/graviton-upland", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/25", role: "Centennial, Lone Tree, Greenwood Village, and Watkins" },
      { name: "therma-mesa", repoUrl: "https://github.com/Colorado-Startups/therma-mesa", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/26", role: "Durango, Bayfield, and Ignacio" },
      { name: "zeolite-plateau", repoUrl: "https://github.com/Colorado-Startups/zeolite-plateau", boardUrl: "https://github.com/orgs/Colorado-Startups/projects/50", role: "Grand Junction, Fruita, and Palisade" },
    ],
  },
];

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
