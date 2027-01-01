// The three human-readable community, contribution, and volunteer leadership
// guides under /guides/. Kept outside GUIDE_SLUGS (core.ts) so the nine
// Startup Resources auto-filtered guides keep their existing strict contracts.
// Indexed in /guides/, /data/guides.json, /llms.txt, /llms-full.txt, and the
// /mcp guide tool.
//
// Plain text answers stay under GUIDE_ANSWER_CHARS (8000) so /mcp returns each
// guide in full without truncation. Every sentence that names Guildalf,
// Resourcus, or Publicus says "Hero Agent" in that same sentence.
import { ACTIVE_PUBLIC_REPO_COUNT, ALL_PUBLIC_REPOS } from "../open-source/repos";
import { CREDITS_PATH, PERKS_PATH } from "../perks/perk-views";

export type CommunityGuideSlug =
  | "how-to-get-involved"
  | "how-to-help-build"
  | "volunteer-leadership-playbook";

export interface CommunityGuideMeta {
  slug: CommunityGuideSlug;
  path: string;
  title: string;
  description: string;
  kicker: string;
  tileCount: string;
  tileMeta: string;
  plainAnswer: string;
}

const repoNamesList = ALL_PUBLIC_REPOS.map((r) => r.name).join(", ");

export const COMMUNITY_GUIDES: readonly CommunityGuideMeta[] = [
  {
    slug: "how-to-get-involved",
    path: "/guides/how-to-get-involved/",
    title: "How to get involved in Colorado Startups",
    description:
      "Your guide to joining Colorado Startups in five minutes: Slack, LinkedIn, Startupers newsletter, Founders Guild, events, resources, all 7 leaderboards, and GitHub Sponsors.",
    kicker: "Community guide",
    tileCount: "7",
    tileMeta: "ways to plug in right now",
    plainAnswer: [
      "Start with five-minute actions to plug into Colorado Startups: join the Slack workspace at https://coloradostartups.org/join/slack/ (requires a verified community account, Turnstile check, and Code of Conduct consent), subscribe to the Startupers newsletter at https://coloradostartups.org/newsletter/ (every other Tuesday), follow the LinkedIn Group and Page via https://coloradostartups.org/community/, subscribe to the public event calendar at https://coloradostartups.org/event-calendar/, create your optional account at https://coloradostartups.org/login/ and opt into the Startupers Directory at https://coloradostartups.org/directory/ (private by default, zero raw emails exposed), rate or nominate entries across all 7 leaderboards at https://coloradostartups.org/leaderboards/, and star or sponsor Colorado Startups on GitHub Sponsors at https://github.com/sponsors/Colorado-Startups.",
      "Community channels: Slack hosts weekly threads including Monday Welcome, Wednesday Asks and Offers, and Friday Colorado Wins, where Guildalf, a Hero Agent powered by AI and run by Colorado Startups, greets newcomers and opens the weekly threads. You can also connect in the LinkedIn Group, follow the LinkedIn Page, and read the Code of Conduct at https://coloradostartups.org/code-of-conduct/.",
      "Founders Guild: founders and cofounders building companies in Colorado can apply to the private Founders Guild at https://coloradostartups.org/founders/ (hosted on https://guild.coloradostartups.org). Acceptance is required. Members level up from Level 0 Trailhead to Level 5 14er, share advice in stage peer rooms, and earn resetting 30-day Sparks karma. The Guild runs on open-source Colorado-Startups/guildalf powered by Guildalf, a Hero Agent.",
      `Events and resources: browse and submit Colorado startup events at https://coloradostartups.org/event-calendar/ and https://coloradostartups.org/event-calendar/submit/, or subscribe via https://coloradostartups.org/calendar.ics in Google Calendar, Apple Calendar, or Outlook Calendar. Find Startup Hikes and Ski Days on Luma. Browse Startup Resources at https://coloradostartups.org/ecosystem-canvas/ (where Resourcus, a Hero Agent, answers questions), suggest new listings at https://coloradostartups.org/ecosystem-canvas/suggest/, browse verified startup perks at https://coloradostartups.org${PERKS_PATH}, and explore verified startup credits at https://coloradostartups.org${CREDITS_PATH}.`,
      "7 dual-pillar Leaderboards at https://coloradostartups.org/leaderboards/: Startups (/startups/), Investment Firms (/investors/), Angel Investors (/angel-investors/), Sponsors (/sponsors/ and /sponsor-leaderboard/), Mentors (/mentors/), Economic Development & SBDC (/economic-development/), and Open-Source Contributors (/contributors/). Each combines verified Proof ($ or #) with 7-criterion Bayesian World Impact Karma (public sorting opens at 5 verified ratings).",
      "GitHub Sponsors: individuals and organizations can back Colorado Startups open-source infrastructure directly at https://github.com/sponsors/Colorado-Startups and appear on https://coloradostartups.org/sponsors/.",
      "Open leadership seats: ready to step up? Read the Volunteer Leadership Playbook at https://coloradostartups.org/guides/volunteer-leadership-playbook/ to explore all 33 open unpaid volunteer seats (3 Community Captains, 7 Regional Connectors, 17 City Leads, and 6 Public Repo Maintainers) and four free zero-coding courses.",
    ].join(" "),
  },
  {
    slug: "how-to-help-build",
    path: "/guides/how-to-help-build/",
    title: "How to help build Colorado Startups",
    description:
      `Contribute with or without coding across all ${ACTIVE_PUBLIC_REPO_COUNT} active public GitHub repos, open data, 7 regional .co sites, Hero Agents, Colympus, and Region Games opt-in.`,
    kicker: "Contribution guide",
    tileCount: String(ACTIVE_PUBLIC_REPO_COUNT),
    tileMeta: "active public GitHub repos",
    plainAnswer: [
      `You do not need to write code to help build Colorado Startups. Every public piece of the ecosystem lives across ${ACTIVE_PUBLIC_REPO_COUNT} active public repositories at https://github.com/Colorado-Startups, and you can contribute through web forms, GitHub's browser editor, Discussions, Issues, or AI-assisted pull requests.`,
      "Non-coder and AI-assisted contributing: use the web forms to suggest a resource (/ecosystem-canvas/suggest/), submit an event (/event-calendar/submit/), or nominate and rate entries on all 7 leaderboards (/leaderboards/). Share ideas in Discussions on Colorado-Startups/website, pick good first issues, or connect any MCP-compatible AI desktop app via https://coloradostartups.org/connect/ to search live open data and draft pull requests. Merged PRs earn +25 Sparks karma via Guildalf, a Hero Agent, and appear on the Contributor Leaderboard at https://coloradostartups.org/contributors/.",
      "Open data and MCP servers: all 14 JSON data files under https://coloradostartups.org/data/ are free to reuse under CC0 1.0 (attribution welcome, not required), paired with /llms.txt, /llms-full.txt, Markdown twins (Accept: text/markdown), and five free read-only MCP servers (Colorado Startups account via OAuth 2.1 required): /mcp (umbrella), /mcp/leaderbeard, /mcp/knowstor, /mcp/perkules, and /mcp/calendriel.",
      "7 regional .co sites and Region Games opt-in: each region runs its own open-source repository, standalone .co website, and /mcp server: photon-mountain, fluxon-ridge, plasma-prairie, neuron-basin, graviton-upland, therma-mesa, and zeolite-plateau. Contributors are never scraped or inferred from private addresses. To credit your public |additions| + |deletions| activity in Region Games to one of the 7 official region slugs, open a pull request adding your id, optional login, and region to data/contributor-leaderboard/regions.yaml in Colorado-Startups/website (https://github.com/Colorado-Startups/website/blob/main/data/contributor-leaderboard/regions.yaml).",
      "Hero Agents and Colympus: Colorado Startups builds open-source Hero Agents powered by AI (people review and approve their work). Explore all 10 core Hero Agents at https://coloradostartups.org/agents/ and Colympus, our free ($0) desktop coworking space, at https://coloradostartups.org/colympus/ and https://coloradostartups.org/colympus/app/. Open-source Linux v1.3.0 is available on GitHub; Mac App Store and Microsoft Store launches are in review. Five additional Creative Hero Agents (foloki, magelin, songstrider, vidionys, vocalrie) live in their own public repos.",
      `All ${ACTIVE_PUBLIC_REPO_COUNT} active public repositories in Colorado-Startups: ${repoNamesList}.`,
      "Support open source directly via GitHub Sponsors at https://github.com/sponsors/Colorado-Startups.",
    ].join(" "),
  },
  {
    slug: "volunteer-leadership-playbook",
    path: "/guides/volunteer-leadership-playbook/",
    title: "Volunteer leadership playbook",
    description:
      "The complete playbook for all 33 open unpaid volunteer seats at Colorado Startups: 3 Community Captains, 7 Regional Connectors, 17 City Leads, 6 Public Repo Maintainers, and 4 free courses.",
    kicker: "Leadership playbook",
    tileCount: "33",
    tileMeta: "open unpaid volunteer seats",
    plainAnswer: [
      "Colorado Startups is run by people with help from AI-powered Hero Agents. There are 33 open unpaid volunteer seats across four areas: 3 Community Captains (Slack Basecamp Captain, LinkedIn Network Captain, Statewide Community Captain), 7 Regional Connectors (Photon Mountain, Fluxon Ridge, Plasma Prairie, Neuron Basin, Graviton Upland, Therma Mesa, and Zeolite Plateau), 17 City Leads (Boulder, Denver, Golden, Downtown Springs, North Springs, South Springs, Fort Collins, Loveland, Windsor, Aurora, Glendale, Centennial, Lone Tree, Bayfield, Durango, Grand Junction, and Fruita), and 6 Public Repo Maintainers (Events, Investors, Perks, Resources, Startups, and Website).",
      "Every seat has its own role guide page at https://coloradostartups.org/get-involved/<seat>/ and online application at https://coloradostartups.org/get-involved/apply/?role=<seat>. Browse all seats at https://coloradostartups.org/get-involved/.",
      "Four free zero-coding courses required for every seat (about 8 hours total, take in any order): (1) Career Essentials in Generative AI by Microsoft and LinkedIn (4 hours, https://www.linkedin.com/learning/paths/career-essentials-in-generative-ai-by-microsoft-and-linkedin), (2) Hugging Face MCP Course: Unit 1 (Fundamentals) (3 hours, https://huggingface.co/learn/mcp-course/unit1/introduction), (3) Contribute to an open-source project on GitHub on Microsoft Learn (27 minutes, https://learn.microsoft.com/en-us/training/modules/contribute-open-source/), and (4) Introduction to MCP Server on Microsoft Learn (35 minutes, https://learn.microsoft.com/en-us/training/modules/mcp-server/).",
      "How applying works: pick a seat and explain why it excites you, complete the four free courses and paste each verification link, then submit your application. Paul Foley, Founder and President, reads every application. If it looks like a fit, Paul sets up an interview.",
      "What a seat gives you: your name, photo, and bio on the Colorado Startups Team page; a title you can list on LinkedIn under Volunteer experience with Colorado Startups as the organization (never as your employer) and a LinkedIn recommendation from Paul at the end of your term; coffees with founders and event tickets reimbursed against receipts within an agreed budget; a one-year renewable term; and free certificates from LinkedIn, Microsoft, and Hugging Face.",
      "House expectations: everyone is welcome; never promise Paul's time, money, investment, sponsorship, event slots, or a role; send VIPs, investors, sponsors, press, and elected officials to Paul; and follow up on promised intros within two days. Guildalf, a Hero Agent, helps greet newcomers and open weekly Slack threads while people lead the community.",
    ].join(" "),
  },
];

export const COMMUNITY_GUIDE_BY_SLUG: Readonly<Record<CommunityGuideSlug, CommunityGuideMeta>> = {
  "how-to-get-involved": COMMUNITY_GUIDES[0]!,
  "how-to-help-build": COMMUNITY_GUIDES[1]!,
  "volunteer-leadership-playbook": COMMUNITY_GUIDES[2]!,
};

export function otherCommunityGuides(slug: CommunityGuideSlug): CommunityGuideMeta[] {
  return COMMUNITY_GUIDES.filter((g) => g.slug !== slug);
}
