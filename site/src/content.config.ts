// Every content collection, in one place. Orchestrator-owned: lanes write the
// data files, not this config. Schemas come from @cs/shared so the build, the
// Worker and the Communitas Worker validate the same shapes.
//
// Layout of data/ (repo root), one owner per folder. These are collections:
//   resources/<stage>/<id>.yaml      L3  one resource per file
//   leaderboard/companies/<id>.yaml  L2  one company per file
//   leaderboard/editions/<id>.yaml   L2  one edition per file
//   team/dwarves.yaml                L10 (copy; L4, L5 and L9 read it)
//   team/people.yaml                 L9
//   team/positions.yaml              L9  open positions for people
//   communitas/routes.yaml           L5  welcome desk routes
//   communitas/threads.yaml          L5  approved Slack thread openers
//   dispatches/*.md                  L1  Publicus's public log
//   legal/*.md                       L6  privacy policy and other legal pages
//
// These are read directly, not as collections:
//   regions/<id>.yaml                lib/regions/match.ts (REGIONS, validated with RegionSchema)
//   leaderboard/notes.yaml           lib/leaderboard/notes.ts
//   positions/*.yaml                 lib/seats/load.ts; scripts/positions/sync-volunteers.mjs writes all but facts.yaml
//   events/upcoming.json             components/events/events.ts; scripts/events/fetch-ics.mjs writes it
//   credits/startup-programs.json    lib/guides/credits.ts
//   communitas/slack.yaml            workers/communitas/scripts/library.mjs

import {
  AngelInvestorEditionSchema,
  AngelInvestorEntrySchema,
  CompanySchema,
  DwarfSchema,
  InvestorEditionSchema,
  InvestorSchema,
  EditionSchema,
  MentorEditionSchema,
  MentorEntrySchema,
  EconDevEditionSchema,
  EconDevEntrySchema,
  PersonSchema,
  PositionSchema,
  ResourceSchema,
  SponsorEditionSchema,
  SponsorEntrySchema,
  ThreadOpenerSchema,
  WelcomeRouteSchema,
} from "@cs/shared";
import { defineCollection } from "astro:content";
import { file, glob } from "astro/loaders";
import { z } from "astro/zod";

const DATA = "../data";

const resources = defineCollection({
  loader: glob({ pattern: "**/*.yaml", base: `${DATA}/resources` }),
  schema: ResourceSchema,
});

const companies = defineCollection({
  loader: glob({ pattern: "*.yaml", base: `${DATA}/leaderboard/companies` }),
  schema: CompanySchema,
});

const editions = defineCollection({
  loader: glob({ pattern: "*.yaml", base: `${DATA}/leaderboard/editions` }),
  schema: EditionSchema,
});

const investors = defineCollection({
  loader: glob({ pattern: "*.yaml", base: `${DATA}/investors/firms` }),
  schema: InvestorSchema,
});

const investorEditions = defineCollection({
  loader: glob({ pattern: "*.yaml", base: `${DATA}/investors/editions` }),
  schema: InvestorEditionSchema,
});

const angelInvestors = defineCollection({
  loader: glob({ pattern: "*.yaml", base: `${DATA}/angel-investors/angels` }),
  schema: AngelInvestorEntrySchema,
});

const angelInvestorEditions = defineCollection({
  loader: glob({ pattern: "*.yaml", base: `${DATA}/angel-investors/editions` }),
  schema: AngelInvestorEditionSchema,
});

const sponsorLeaderboard = defineCollection({
  loader: glob({ pattern: "*.yaml", base: `${DATA}/sponsor-leaderboard/sponsors` }),
  schema: SponsorEntrySchema,
});

const sponsorEditions = defineCollection({
  loader: glob({ pattern: "*.yaml", base: `${DATA}/sponsor-leaderboard/editions` }),
  schema: SponsorEditionSchema,
});

const mentorLeaderboard = defineCollection({
  loader: glob({ pattern: "*.yaml", base: `${DATA}/mentor-leaderboard/mentors` }),
  schema: MentorEntrySchema,
});

const mentorEditions = defineCollection({
  loader: glob({ pattern: "*.yaml", base: `${DATA}/mentor-leaderboard/editions` }),
  schema: MentorEditionSchema,
});

const econDevLeaderboard = defineCollection({
  loader: glob({ pattern: "*.yaml", base: `${DATA}/economic-development/orgs` }),
  schema: EconDevEntrySchema,
});

const econDevEditions = defineCollection({
  loader: glob({ pattern: "*.yaml", base: `${DATA}/economic-development/editions` }),
  schema: EconDevEditionSchema,
});

const dwarves = defineCollection({
  loader: file(`${DATA}/team/dwarves.yaml`),
  schema: DwarfSchema,
});

const people = defineCollection({
  loader: file(`${DATA}/team/people.yaml`),
  schema: PersonSchema,
});

const positions = defineCollection({
  loader: file(`${DATA}/team/positions.yaml`),
  schema: PositionSchema,
});

const welcomeRoutes = defineCollection({
  loader: file(`${DATA}/communitas/routes.yaml`),
  schema: WelcomeRouteSchema,
});

// The build checks threads.yaml against ThreadOpenerSchema here, and the
// Communitas Worker validates and posts it. The only page that reads it is
// home, for the Slack threads behind its doors (WelcomeDesk compact, step P4).
const threads = defineCollection({
  loader: file(`${DATA}/communitas/threads.yaml`),
  schema: ThreadOpenerSchema,
});

const dispatches = defineCollection({
  loader: glob({ pattern: "*.md", base: `${DATA}/dispatches` }),
  schema: z.object({
    title: z.string().max(120),
    date: z.coerce.date(),
    summary: z.string().max(300),
    tags: z.array(z.string()).default([]),
  }),
});

const legal = defineCollection({
  loader: glob({ pattern: "*.md", base: `${DATA}/legal` }),
  schema: z.object({
    title: z.string(),
    updated: z.coerce.date(),
    summary: z.string().max(300),
    // Paul approves each policy at Gate B. Until a file says "approved", its
    // page shows a draft notice (L13, decision on PR #23).
    status: z.enum(["draft", "approved"]).default("draft"),
  }),
});

export const collections = {
  resources,
  companies,
  editions,
  investors,
  investorEditions,
  angelInvestors,
  angelInvestorEditions,
  sponsorLeaderboard,
  sponsorEditions,
  mentorLeaderboard,
  mentorEditions,
  econDevLeaderboard,
  econDevEditions,
  dwarves,
  people,
  positions,
  welcomeRoutes,
  threads,
  dispatches,
  legal,
};
