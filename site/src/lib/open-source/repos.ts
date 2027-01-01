// Shared catalog of all 50 active public repositories in Colorado-Startups.
// Pure data with zero node:* or Astro imports so both Astro pages and the
// Cloudflare workerd /mcp Worker import one canonical list.
//
// Copy stays free of em dashes, spaced en dashes, and Decision 44 barred
// words so /contribute/ and its unit tests consume it directly.

export interface PublicRepo {
  name: string;
  repoUrl: string;
  boardUrl?: string;
  role: string;
  regionId?: string;
}

export interface PublicRepoGroup {
  group: string;
  repos: readonly PublicRepo[];
}

const org = (name: string) => `https://github.com/Colorado-Startups/${name}`;
const board = (n: number) => `https://github.com/orgs/Colorado-Startups/projects/${n}`;

export const ALL_PUBLIC_REPOS_GROUPS: readonly PublicRepoGroup[] = [
  {
    group: "Website, Brand & Shared Infrastructure",
    repos: [
      { name: "website", repoUrl: org("website"), boardUrl: board(13), role: "Public site, 7 regional Workers, /mcp umbrella" },
      { name: "brand", repoUrl: org("brand"), role: "Brand v5 tokens, crests, and art pipeline" },
      { name: ".github", repoUrl: org(".github"), role: "Colorado Startups GitHub organization profile and defaults" },
      { name: "ai-application-connectors", repoUrl: org("ai-application-connectors"), boardUrl: board(56), role: "Canonical AI desktop and CLI app registry, prompt-first MCP recipes, atomic config writers, and packagers" },
      { name: "post-quantum-encrypted-logins", repoUrl: org("post-quantum-encrypted-logins"), boardUrl: board(53), role: "Passkeys, TOTP, OAuth/OIDC, and ML-KEM/ML-DSA auth SDK for Workers and D1" },
      { name: "cloudflare-free-tier-guard", repoUrl: org("cloudflare-free-tier-guard"), role: "Zero-dollar Cloudflare Free Tier guardrails for Workers AI, D1, R2, and MCP" },
      { name: "codysseus", repoUrl: org("codysseus"), role: "Offline catalog preview, evidence-bound model ranking, and desktop routing CLI" },
    ],
  },
  {
    group: "Guild & Community",
    repos: [
      { name: "guild", repoUrl: org("guild"), boardUrl: board(34), role: "Colorado Startups Founders Guild config and deployment" },
      { name: "guildalf", repoUrl: org("guildalf"), boardUrl: board(30), role: "Open-source Guild engine (Level 0 to Level 5, Sparks, D1, MCP)" },
    ],
  },
  {
    group: "Leaderboards & Engine",
    repos: [
      { name: "leaderbeard", repoUrl: org("leaderbeard"), boardUrl: board(38), role: "Dual-pillar Proof ($) and World Impact Karma leaderboard engine" },
      { name: "startup-leaderboard", repoUrl: org("startup-leaderboard"), boardUrl: board(22), role: "Colorado startups and past-year $220K+ cash-comp headcount schema" },
      { name: "investor-leaderboard", repoUrl: org("investor-leaderboard"), boardUrl: board(23), role: "107 Colorado investor firms and rubric" },
      { name: "angel-investor-leaderboard", repoUrl: org("angel-investor-leaderboard"), role: "Individual Colorado angel investors writing personal checks and rubric" },
      { name: "sponsor-leaderboard", repoUrl: org("sponsor-leaderboard"), boardUrl: board(40), role: "Colorado community sponsors and Impact Karma rubric" },
      { name: "mentor-leaderboard", repoUrl: org("mentor-leaderboard"), boardUrl: board(44), role: "Colorado mentor programs and verified hours schema" },
      { name: "economic-development-leaderboard", repoUrl: org("economic-development-leaderboard"), role: "Colorado SBDC centers and economic development organizations leaderboard" },
      { name: "contributor-leaderboard", repoUrl: org("contributor-leaderboard"), role: "Live GitHub |additions| + |deletions| standings and World Impact Karma" },
    ],
  },
  {
    group: "Resources, Events, Perks & Legal Templates",
    repos: [
      { name: "resources", repoUrl: org("resources"), boardUrl: board(21), role: "Colorado Startup Resources catalog (758 active)" },
      { name: "events", repoUrl: org("events"), boardUrl: board(20), role: "Colorado startup events aggregator and ICS feeds" },
      { name: "perks", repoUrl: org("perks"), boardUrl: board(16), role: "Startup credit and perk programs catalog (52 total programs)" },
      { name: "startup-legal-templates", repoUrl: org("startup-legal-templates"), role: "Free CC0 1.0 startup legal templates (78 docs), checklist, and read-only MCP" },
    ],
  },
  {
    group: "Colympus & Hero Agent Apps",
    repos: [
      { name: "colympus", repoUrl: org("colympus"), role: "Open-source desktop coworking space uniting the Hero Agents" },
      { name: "character-kit", repoUrl: org("character-kit"), role: "Shared UI, native shell, Worker base, and build workflows for Hero Agent apps" },
      { name: "webseidon", repoUrl: org("webseidon"), boardUrl: board(28), role: "3D map, site compiler, Astro 7 + /mcp starter, and security engine" },
      { name: "knowstor", repoUrl: org("knowstor"), boardUrl: board(41), role: "Open-source resource directory engine and Hero Agent app" },
      { name: "calendriel", repoUrl: org("calendriel"), boardUrl: board(36), role: "Open-source event calendar engine and Hero Agent app" },
      { name: "perkules", repoUrl: org("perkules"), boardUrl: board(32), role: "Open-source perks hub engine and Hero Agent app" },
      { name: "linken", repoUrl: org("linken"), role: "Open-source LinkedIn network Hero Agent using your own data export" },
      { name: "assistwen", repoUrl: org("assistwen"), role: "Open-source executive assistant Hero Agent for mail, calendar, and docs" },
      { name: "legallas", repoUrl: org("legallas"), role: "Open-source legal workflow Hero Agent (not a lawyer or law firm)" },
      { name: "gameia", repoUrl: org("gameia"), role: "Open-source 3D character app studio Hero Agent" },
      { name: "foloki", repoUrl: org("foloki"), role: "Sound Trickster creative Hero Agent for Colympus" },
      { name: "magelin", repoUrl: org("magelin"), role: "Image Weaver creative Hero Agent for Colympus" },
      { name: "songstrider", repoUrl: org("songstrider"), role: "Trailhead Composer creative Hero Agent for Colympus" },
      { name: "vidionys", repoUrl: org("vidionys"), role: "Motion Reveler creative Hero Agent for Colympus" },
      { name: "vocalrie", repoUrl: org("vocalrie"), role: "Voice Herald creative Hero Agent for Colympus" },
    ],
  },
  {
    group: "7 Colorado Regions",
    repos: [
      { name: "photon-mountain", repoUrl: org("photon-mountain"), boardUrl: board(7), regionId: "photon-mountain", role: "Boulder, Golden, Arvada, and Denver" },
      { name: "fluxon-ridge", repoUrl: org("fluxon-ridge"), boardUrl: board(11), regionId: "fluxon-ridge", role: "Colorado Springs and Fountain" },
      { name: "plasma-prairie", repoUrl: org("plasma-prairie"), boardUrl: board(8), regionId: "plasma-prairie", role: "Fort Collins, Loveland, Windsor, and Greeley" },
      { name: "neuron-basin", repoUrl: org("neuron-basin"), boardUrl: board(24), regionId: "neuron-basin", role: "Aurora, Glendale, and Cherry Hills Village" },
      { name: "graviton-upland", repoUrl: org("graviton-upland"), boardUrl: board(25), regionId: "graviton-upland", role: "Centennial, Lone Tree, Greenwood Village, and Watkins" },
      { name: "therma-mesa", repoUrl: org("therma-mesa"), boardUrl: board(26), regionId: "therma-mesa", role: "Durango, Bayfield, and Ignacio" },
      { name: "zeolite-plateau", repoUrl: org("zeolite-plateau"), boardUrl: board(50), regionId: "zeolite-plateau", role: "Grand Junction, Fruita, and Palisade" },
    ],
  },
  {
    group: "7 Regional Moonshot Projects",
    repos: [
      { name: "photonic-computer", repoUrl: org("photonic-computer"), boardUrl: board(65), regionId: "photon-mountain", role: "Photon Mountain open-source light-based computing project (CC0 1.0)" },
      { name: "satellite-sling", repoUrl: org("satellite-sling"), boardUrl: board(72), regionId: "fluxon-ridge", role: "Fluxon Ridge open-source propellantless launch project (CC0 1.0)" },
      { name: "fusion-reactor", repoUrl: org("fusion-reactor"), boardUrl: board(66), regionId: "plasma-prairie", role: "Plasma Prairie open-source community fusion reactor blueprints and CAD" },
      { name: "neural-halo", repoUrl: org("neural-halo"), boardUrl: board(68), regionId: "neuron-basin", role: "Neuron Basin open-source non-invasive neural interface project (CC0 1.0)" },
      { name: "antigravity-craft", repoUrl: org("antigravity-craft"), boardUrl: board(67), regionId: "graviton-upland", role: "Graviton Upland open-source field-propulsion craft research" },
      { name: "geothermal-reactor", repoUrl: org("geothermal-reactor"), boardUrl: board(70), regionId: "therma-mesa", role: "Therma Mesa open-source planetary-heat power reactor (CC0 1.0)" },
      { name: "water-harvester", repoUrl: org("water-harvester"), boardUrl: board(71), regionId: "zeolite-plateau", role: "Zeolite Plateau open-source solar atmospheric water harvester (CC0 1.0)" },
    ],
  },
];

export const ALL_PUBLIC_REPOS: readonly PublicRepo[] = ALL_PUBLIC_REPOS_GROUPS.flatMap((g) => g.repos);

export const ACTIVE_PUBLIC_REPO_COUNT = ALL_PUBLIC_REPOS.length;
