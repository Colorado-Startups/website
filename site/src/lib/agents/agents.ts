// The Hero Agents on /agents/ (step A6a), in two groups. No agent's name, role
// or disclosure line is typed here; each comes from its source:
//
//   On this site          the keepers in data/team/dwarves.yaml, in file order:
//                         name, title, role (the one line) and disclosure
//   In your own AI tool   brand.json `characters` with agents_page: true
//                         (data/brand/brand.json, pulled at the brand.lock.json
//                         tag by scripts/brand/pull.mjs): name, card, repo and
//                         disclosure
//
// This file adds only what neither source holds: where each keeper works on
// this site, and each project's one line and install paths, from its own
// README on GitHub. A shown character with no README entry here, or a keeper
// with no place on the site, stops the build, so a flag flipped in a brand
// release cannot ship a half-filled card.
//
// test/unit/agents/agents.test.ts checks this file against the sources, and
// test/dom/agents.test.ts checks the built page.
import { type Dwarf, DwarfSchema } from "@cs/shared";
import { parse } from "yaml";
import { z } from "zod";

import BRAND from "../../../../data/brand/brand.json";
import dwarvesRaw from "../../../../data/team/dwarves.yaml?raw";
import { brandArt } from "../../components/art/art-assets";
import { portraitAlt, type KeeperId } from "../../components/art/keepers";

/**
 * The apps an install path may name, the ones 01_doctrine/ai_recommend.yaml
 * lets the site offer. test/unit/agents/agents.test.ts reads that file to hold
 * this list to it.
 */
export const INSTALL_APPS = [
  "Hermes",
  "OpenCode",
  "Goose",
  "OpenHands",
  "Zed",
  "Open-weight models on Cloudflare",
  "Claude Code",
  "Claude Desktop",
  "claude.ai",
  "Devin Desktop",
  "Antigravity",
] as const;
export type InstallApp = (typeof INSTALL_APPS)[number];

/** One way to install a project, as its README writes it. */
export interface InstallPath {
  app: InstallApp;
  /** What to run, word for word from the README. */
  commands: readonly string[];
  /** The README section with the full steps, on the project's own repo. */
  steps: string;
}

/** A keeper: a Hero Agent that runs on this site. */
export interface SiteAgent {
  group: "site";
  id: KeeperId;
  name: string;
  /** The one plain line: the keeper's role in dwarves.yaml. */
  what: string;
  /** Where it works on this site. */
  where: { href: string; label: string };
  disclosure: string;
  alt: string;
}

/** An open-source Hero Agent that runs in your own AI tool. */
export interface ProjectAgent {
  group: "project";
  id: string;
  name: string;
  /** The one plain line, from the project's README. */
  what: string;
  /** A short line from the repo: its platform and that it is not affiliated. */
  note: string;
  repo: string;
  repoUrl: string;
  /** Art key for the brand's social card, e.g. "brand/link". */
  card: string;
  cardAlt: string;
  install: readonly InstallPath[];
  /** Optional internal app deep-dive page link (e.g. /linken-app/). */
  appPage?: { href: string; label: string };
  disclosure: string;
}

/** A brand.json character, as the brand release ships it. */
const CharacterSchema = z.object({
  name: z.string().min(1),
  card: z.string().regex(/^social\/[a-z0-9-]+\.(?:jpg|png)$/),
  what: z.string().min(1),
  repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  agents_page: z.boolean(),
  disclosure: z.string().min(10),
});
export type Character = z.infer<typeof CharacterSchema>;

export const KEEPERS: readonly Dwarf[] = (parse(dwarvesRaw) as unknown[]).map((d) => DwarfSchema.parse(d));
// Keys the page does not read, such as agents_page_note, are dropped.
const CHARACTERS: readonly Character[] = z.array(CharacterSchema).parse(BRAND.characters);

/**
 * Where each active keeper works on this site:
 * Guildalf (id: communitas) runs the welcome desk on /community/ (WelcomeDesk),
 * and Resourcus answers on /ask/ (ResourcusPanel; Startup Resources shows the same panel).
 * Publicus was retired from active site use.
 */
export const KEEPER_HOMES: Readonly<Partial<Record<KeeperId, { href: string; label: string }>>> = {
  communitas: { href: "/community/", label: "Visit the welcome desk" },
  resourcus: { href: "/ask/", label: "Ask Resourcus" },
};

/**
 * Each project's line and install paths, keyed by repo, from its README on
 * GitHub (gh api repos/<repo>/readme, read 2026-11-16; Linken's entry re-read
 * 2026-11-20, after its rename from Link). Only Claude and OpenCode paths are
 * kept (01_doctrine/ai_recommend.yaml). All eight brand characters carry
 * agents_page: true (Legallas joined at brand v5.5.0; Calendriel joined at 68654dd). A key is the brand's
 * `repo` for that character (brand v4.5.0 moved Linken's to
 * Colorado-Startups/linken); the tests tie the key and each `steps` URL to it.
 */
export const CHARACTER_DISPLAY_OVERRIDES: Readonly<
  Record<string, { name: string; what: string; disclosure: string }>
> = {
  "Colorado-Startups/resourzeus": {
    name: "Knowstor",
    what: "A blue-robed alpine wisdom sage of guides and startup resources",
    disclosure:
      "Knowstor is an open-source Hero Agent from Colorado Startups. It runs in your own AI tool and can make mistakes, so verify guides, listing links, categories, and coverage before publishing.",
  },
};

export const PROJECT_README: Readonly<Record<string, { what: string; note: string; appPage?: { href: string; label: string }; install: readonly InstallPath[] }>> = {
  "Colorado-Startups/linken": {
    // README's "Clean up" row, then its second tagline sentence.
    what: "Keeps the contacts who matter, removes clear spam, paced. Nothing posts until you click.",
    note: "Free Linux source on GitHub; Mac and Windows inside Colympus. Not affiliated with LinkedIn.",
    appPage: { href: "/linken-app/", label: "Linken App" },
    install: [
      {
        app: "Claude Code",
        // README "Install", step 1.
        commands: ["/plugin install linken --marketplace Colorado-Startups/linken"],
        steps: "https://github.com/Colorado-Startups/linken#install",
      },
    ],
  },
  "Colorado-Startups/legallas": {
    // README & web/connect/claude-code.md: private legal data room (Startup Formation, Fundraising, Litigation) on free Cloudflare Workers, D1, and R2 with Remote /mcp.
    what: "Runs private startup formation, fundraising, and litigation data rooms on free Cloudflare Workers, D1, and R2 with Remote /mcp.",
    note: "Free Linux source on GitHub; Mac and Windows inside Colympus. Not a lawyer or law firm; not affiliated with Cloudflare.",
    appPage: { href: "/legallas-app/", label: "Legallas App" },
    install: [
      {
        app: "Claude Code",
        // web/connect/claude-code.md registration command; root README #set-up-a-room holds room setup.
        commands: ["claude mcp add --transport http legallas https://your-room.example.com/mcp"],
        steps: "https://github.com/Colorado-Startups/legallas#set-up-a-room",
      },
    ],
  },
  "Colorado-Startups/webseidon": {
    // README role and architecture table: Astro 7 starter, Remote /mcp Worker, and 3D Harbor audits on $0 Cloudflare Workers.
    what: "Builds and ships Astro sites on $0 Cloudflare Workers paired with desktop AI tools over Remote /mcp.",
    note: "Free Linux source on GitHub; Mac and Windows inside Colympus. Not affiliated with Cloudflare.",
    appPage: { href: "/webseidon-app/", label: "Webseidon App" },
    install: [
      {
        app: "Claude Code",
        // README "Quickstart & Verification".
        commands: ["/plugin marketplace add Colorado-Startups/webseidon", "/plugin install webseidon@webseidon"],
        steps: "https://github.com/Colorado-Startups/webseidon#quickstart--verification",
      },
    ],
  },
  "Colorado-Startups/guildalf": {
    // README Architecture & Quickstart: Cloudflare Workers + D1 + R2 + Remote /mcp community platform.
    what: "Runs open-source founder forums, L0-L5 peer halls, and 30-day Sparks karma on $0 Cloudflare Workers with Remote /mcp.",
    note: "Apache-2.0 source on GitHub; Mac and Windows inside Colympus. Not affiliated with Cloudflare.",
    appPage: { href: "/guildalf-app/", label: "Guildalf App" },
    install: [
      {
        app: "Open-weight models on Cloudflare",
        // README "Quickstart".
        commands: ["npx wrangler d1 migrations apply guildalf-db --remote", "npx wrangler deploy"],
        steps: "https://github.com/Colorado-Startups/guildalf#quickstart",
      },
    ],
  },
  "Colorado-Startups/assistwen": {
    // README & AI-Desktop-Setup: separate self-host Worker deploy from Claude pairing CLI.
    what: "Runs Mirror Spire Inbox Zero, Chrono Calendar scheduling, and Scroll Vault Drive triage on $0 Cloudflare Workers with Remote /mcp.",
    note: "Apache-2.0 source on GitHub; Mac and Windows inside Colympus. Not affiliated with Google, Microsoft, or Apple.",
    appPage: { href: "/assistwen-app/", label: "Assistwen App" },
    install: [
      {
        app: "Open-weight models on Cloudflare",
        commands: ["cp worker/wrangler.example.jsonc worker/wrangler.jsonc && npx wrangler deploy --cwd worker"],
        steps: "https://github.com/Colorado-Startups/assistwen#governance--links",
      },
      {
        app: "Claude Code",
        commands: ["node tools/connect-ai.mjs --client claude --url https://your-worker.workers.dev/mcp"],
        steps: "https://github.com/Colorado-Startups/assistwen#governance--links",
      },
    ],
  },
  "Colorado-Startups/perkules": {
    // README Capabilities & Quickstart: topic-first Workers + D1 + dual-spec Remote /mcp perks hub + free Linux app.
    what: "Launches a branded, topic-first, trap-checked Perks Hub and free Linux app on $0 cardless Cloudflare Workers and D1 with Remote /mcp.",
    note: "Free Linux app on GitHub; Mac and Windows inside Colympus. Not affiliated with Cloudflare.",
    appPage: { href: "/perkules-app/", label: "Perkules App" },
    install: [
      {
        app: "Hermes",
        // Live Colorado Startups MCP endpoint for Perkules (Perks & Credits).
        commands: ["hermes mcp add perkules --url https://coloradostartups.org/mcp/perkules"],
        steps: "https://github.com/Colorado-Startups/perkules#quickstart",
      },
      {
        app: "Open-weight models on Cloudflare",
        // README "Quickstart": tests run at repo root, Worker deploy runs from worker/ (D1 + sync secret steps in Repo docs).
        commands: ["npm test", "cd worker && npx wrangler deploy"],
        steps: "https://github.com/Colorado-Startups/perkules#quickstart",
      },
    ],
  },
  "Colorado-Startups/calendriel": {
    // README Architecture & Dual AI Desktop Pack: topic-and-region event calendar on $0 Cloudflare Workers + Remote /mcp.
    what: "Runs a topic-and-region event calendar, .ics and RSS feeds, and read-only Remote /mcp on $0 Cloudflare Workers.",
    note: "Free Linux desktop app on GitHub; Mac and Windows inside Colympus. Not affiliated with Cloudflare.",
    appPage: { href: "/calendriel-app/", label: "Calendriel App" },
    install: [
      {
        app: "Hermes",
        // Live Colorado Startups MCP endpoint for Calendriel.
        commands: ["hermes mcp add calendriel --url https://coloradostartups.org/mcp/calendriel"],
        steps: "https://github.com/Colorado-Startups/calendriel#connect-to-claude-code",
      },
    ],
  },
  "Colorado-Startups/resourzeus": {
    what: "Runs an open-source AI-searchable guides, playbooks, and verified resource directory engine with Atlas Mastery, static CDN output, and stateless /mcp on $0 Cloudflare Workers.",
    note: "Apache-2.0 engine and free Linux desktop installer; Mac and Windows inside Colympus. Not affiliated with Cloudflare.",
    appPage: { href: "/resourzeus-app/", label: "Knowstor App" },
    install: [
      {
        app: "Hermes",
        // Live Colorado Startups MCP endpoint for Knowstor (internal slug: resourzeus).
        commands: ["hermes mcp add resourzeus --url https://coloradostartups.org/mcp/resourzeus"],
        steps: "https://github.com/Colorado-Startups/resourzeus#architecture",
      },
    ],
  },
  "Colorado-Startups/gameia": {
    what: "Builds AI-connected 3D game repos across GitHub, Cloudflare Free Tier Workers (/mcp), Linux desktop apps, and companion apps.",
    note: "Apache-2.0 engine and free Linux app; Mac and Windows inside Colympus. Not affiliated with Cloudflare.",
    appPage: { href: "/gameia-app/", label: "Gameia App" },
    install: [
      {
        app: "Hermes",
        commands: ["hermes mcp add gameia --url https://gameia-demo.coloradostartups.workers.dev/mcp"],
        steps: "https://github.com/Colorado-Startups/gameia#quick-cli",
      },
    ],
  },
  "Colorado-Startups/leaderbeard": {
    what: "Runs an open-source dual-pillar Proof and Community Karma leaderboard engine with a verified A-to-Z Directory and Remote /mcp on $0 Cloudflare Workers.",
    note: "Apache-2.0 engine and free Linux desktop app; Mac and Windows inside Colympus. Not affiliated with Cloudflare.",
    appPage: { href: "/leaderbeard-app/", label: "Leaderbeard App" },
    install: [
      {
        app: "Hermes",
        // Live Colorado Startups MCP endpoint for Leaderbeard (all 7 leaderboards).
        commands: ["hermes mcp add leaderbeard --url https://coloradostartups.org/mcp/leaderbeard"],
        steps: "https://github.com/Colorado-Startups/leaderbeard#quickstart",
      },
    ],
  },
};

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const cardKey = (card: string) => `brand/${card.replace(/^.*\//, "").replace(/\.[a-z]+$/, "")}`;

/** Alt text for a project's card: its name, that it is a Hero Agent, and what the card shows. */
export function cardAlt(c: Pick<Character, "name" | "what">): string {
  return `${c.name}, an open-source Hero Agent, painted as ${lowerFirst(c.what.trim())}.`;
}

/** The keepers, in file order, each with its place on the site. Throws for a keeper with none. */
export function siteAgents(
  keepers: readonly Dwarf[] = KEEPERS,
  homes: Readonly<Partial<Record<string, { href: string; label: string }>>> = KEEPER_HOMES,
): SiteAgent[] {
  return keepers.map((k) => {
    const where = homes[k.id];
    if (!where) throw new Error(`/agents/: keeper "${k.id}" has no place on the site in KEEPER_HOMES (lib/agents/agents.ts)`);
    return { group: "site", id: k.id, name: k.name, what: k.role, where, disclosure: k.disclosure, alt: portraitAlt(k.id, k.name, k.title) };
  });
}

/**
 * The brand's characters with agents_page: true, in brand order. Throws for a
 * shown character with no README entry or no pulled card, so a flag that flips
 * in a brand release fails the build until this file and the page catch up.
 */
export function projectAgents(
  characters: readonly Character[] = CHARACTERS,
  readme: typeof PROJECT_README = PROJECT_README,
  hasArt: (key: string) => boolean = (key) => brandArt(key) !== undefined,
): ProjectAgent[] {
  return characters
    .filter((c) => c.agents_page)
    .map((c) => {
      const extra = readme[c.repo];
      if (!extra) throw new Error(`/agents/: ${c.name} is on the page (agents_page: true) but PROJECT_README has no entry for ${c.repo}`);
      const override = CHARACTER_DISPLAY_OVERRIDES[c.repo];
      const displayName = override?.name ?? c.name;
      const displayWhat = override?.what ?? c.what;
      const displayDisclosure = override?.disclosure ?? c.disclosure;
      const card = cardKey(c.card);
      if (!hasArt(card)) throw new Error(`/agents/: ${displayName}'s card ${c.card} is not pulled (brand.lock.json)`);
      return {
        group: "project",
        id: c.name.toLowerCase(),
        name: displayName,
        what: extra.what,
        note: extra.note,
        repo: c.repo,
        repoUrl: `https://github.com/${c.repo}`,
        card,
        cardAlt: cardAlt({ name: displayName, what: displayWhat }),
        install: extra.install,
        ...(extra.appPage ? { appPage: extra.appPage } : {}),
        disclosure: displayDisclosure,
      };
    });
}

export const SITE_AGENTS: readonly SiteAgent[] = siteAgents();
export const PROJECT_AGENTS: readonly ProjectAgent[] = projectAgents();
