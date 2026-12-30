// Builds typed Seat records for all 33 open volunteer seats: the 8 kit-synced
// seats from data/positions/*.yaml (via loadSeats()) plus the 25 remaining
// seats (2 Community Captains, 17 City Leads, 6 Public Repo Maintainers)
// derived from data/team/positions.yaml.
//
// Copy rules (Decision 67, site/test/dom/l38/seats.test.ts):
// - Zero banned words (paid, pay, salary, stipend, hiring, hire, job, contributor).
// - Zero digits in copy (write numbers in words).
// - Every mention of Guildalf, Resourcus, Publicus, Knowstor, Calendriel, Perkules, or Leaderbeard says "Hero Agent" in the same sentence.
import type { ApplyRoleId, Position } from "@cs/shared";

import { REGIONS } from "../regions/match";
import { loadSeats, type Seat } from "./load";

const REGION_NAME_BY_ID = new Map<string, string>(REGIONS.map((r) => [r.id, r.name] as const));

const CITY_WHERE: Readonly<Record<string, string>> = {
  "boulder-host": "Boulder, Colorado",
  "denver-host": "Central Denver, Colorado",
  "golden-host": "Golden and Arvada, Colorado",
  "downtown-springs-host": "Downtown Colorado Springs and Westside",
  "north-springs-host": "Northgate, InterQuest, and Briargate",
  "south-springs-host": "South Colorado Springs and Fountain",
  "fort-collins-host": "Fort Collins, Colorado",
  "loveland-host": "Loveland and Berthoud, Colorado",
  "windsor-host": "Windsor, Timnath, and Severance",
  "aurora-host": "Aurora and Fitzsimons corridor",
  "glendale-host": "Glendale and Cherry Hills Village",
  "centennial-host": "Centennial and Greenwood Village",
  "lone-tree-host": "Lone Tree and High Plains corridor",
  "bayfield-host": "Bayfield and Pagosa Springs",
  "durango-host": "Durango and Animas Valley",
  "grand-junction-host": "Grand Junction, Colorado",
  "fruita-host": "Fruita and Palisade",
};

const EXTRA_SEAT_META: Readonly<
  Record<
    Exclude<ApplyRoleId, "slack-community-lead" | `${string}-connector`>,
    { eyebrow: string; where: string; oneLiner: string; bring: readonly string[] }
  >
> = {
  "linkedin-network-captain": {
    eyebrow: "Online, statewide",
    where: "LinkedIn Group, across Colorado",
    oneLiner:
      "Make the Colorado Startups LinkedIn Group a welcoming place where founders share wins, ask questions, and meet peers across the state.",
    bring: [
      "You enjoy sparking warm, helpful conversations on LinkedIn.",
      "You notice great founder stories and like lifting others up.",
      "You stay calm, fair, and faithful to the Code of Conduct.",
      "You care about founders building companies across Colorado.",
    ],
  },
  "community-organizer": {
    eyebrow: "Statewide, Colorado",
    where: "Across every Colorado region",
    oneLiner:
      "Bring all seven regions together through shared meetups, clear playbooks, and warm welcomes for founders in every corner of Colorado.",
    bring: [
      "You enjoy organizing people and keeping momentum steady.",
      "You like supporting regional leaders across big cities and small towns.",
      "You follow through quickly on intros and shared notes.",
      "You care about every Colorado builder having a seat at the table.",
    ],
  },
  "events-maintainer": {
    eyebrow: "Open source, statewide",
    where: "GitHub and online, across Colorado",
    oneLiner:
      "Keep the public Colorado Startups events directory and shared calendar accurate so founders never miss a great meetup or demo day.",
    bring: [
      "You enjoy keeping schedules, links, and listings tidy.",
      "You are curious about GitHub pull requests and AI desktop tools.",
      "You spot duplicate or outdated event listings quickly.",
      "You care about founders finding local rooms to walk into.",
    ],
  },
  "investors-maintainer": {
    eyebrow: "Open source, statewide",
    where: "GitHub and online, across Colorado",
    oneLiner:
      "Steward the public Colorado investor directory and review updates so founders can research active funds and angel groups with confidence.",
    bring: [
      "You value clear facts, primary sources, and accurate records.",
      "You are excited to review GitHub updates using AI desktop tools.",
      "You keep listings neutral, fair, and open to everyone.",
      "You care about transparent ecosystem data for Colorado founders.",
    ],
  },
  "perks-maintainer": {
    eyebrow: "Open source, statewide",
    where: "GitHub and online, across Colorado",
    oneLiner:
      "Keep verified startup credit programs and trap warnings accurate so founders save real runway before signing up for cloud and AI tools.",
    bring: [
      "You like reading fine print so founders avoid surprise bills.",
      "You enjoy using AI desktop tools to verify official program pages.",
      "You appreciate clear, honest notes over marketing hype.",
      "You want early-stage teams to stretch every dollar further.",
    ],
  },
  "resources-maintainer": {
    eyebrow: "Open source, statewide",
    where: "GitHub and online, across Colorado",
    oneLiner:
      "Keep the public Startup Resources directory fresh alongside Knowstor, a Hero Agent, so every founder finds real help in their city.",
    bring: [
      "You enjoy discovering programs, grants, and workspaces in Colorado.",
      "You like testing links and reviewing suggestions with AI desktop tools.",
      "You care about newcomers getting reliable, up-to-date answers.",
      "You follow through cleanly on community pull requests.",
    ],
  },
  "startups-maintainer": {
    eyebrow: "Open source, statewide",
    where: "GitHub and online, across Colorado",
    oneLiner:
      "Steward the public Colorado Startups directory and honoree nominations so emerging companies across every region get seen and celebrated.",
    bring: [
      "You love keeping up with new companies launching across Colorado.",
      "You value careful verification and clear public sources.",
      "You enjoy reviewing pull requests with AI desktop tools.",
      "You keep recognition fair, accurate, and community-driven.",
    ],
  },
  "website-maintainer": {
    eyebrow: "Open source, statewide",
    where: "GitHub and online, across Colorado",
    oneLiner:
      "Help steer the public coloradostartups.org codebase, turn fresh ideas into clear issues, and welcome new builders opening their first pull request.",
    bring: [
      "You enjoy keeping websites fast, clear, and accessible.",
      "You like turning rough ideas into small, well-scoped GitHub issues.",
      "You welcome newcomers kindly during pull request reviews.",
      "You are excited to pair GitHub workflows with AI desktop apps.",
    ],
  },
  // City leads filled dynamically below
  "boulder-host": { eyebrow: "", where: "", oneLiner: "", bring: [] },
  "denver-host": { eyebrow: "", where: "", oneLiner: "", bring: [] },
  "golden-host": { eyebrow: "", where: "", oneLiner: "", bring: [] },
  "downtown-springs-host": { eyebrow: "", where: "", oneLiner: "", bring: [] },
  "north-springs-host": { eyebrow: "", where: "", oneLiner: "", bring: [] },
  "south-springs-host": { eyebrow: "", where: "", oneLiner: "", bring: [] },
  "fort-collins-host": { eyebrow: "", where: "", oneLiner: "", bring: [] },
  "loveland-host": { eyebrow: "", where: "", oneLiner: "", bring: [] },
  "windsor-host": { eyebrow: "", where: "", oneLiner: "", bring: [] },
  "aurora-host": { eyebrow: "", where: "", oneLiner: "", bring: [] },
  "glendale-host": { eyebrow: "", where: "", oneLiner: "", bring: [] },
  "centennial-host": { eyebrow: "", where: "", oneLiner: "", bring: [] },
  "lone-tree-host": { eyebrow: "", where: "", oneLiner: "", bring: [] },
  "bayfield-host": { eyebrow: "", where: "", oneLiner: "", bring: [] },
  "durango-host": { eyebrow: "", where: "", oneLiner: "", bring: [] },
  "grand-junction-host": { eyebrow: "", where: "", oneLiner: "", bring: [] },
  "fruita-host": { eyebrow: "", where: "", oneLiner: "", bring: [] },
};

const CITY_HOST_BRING = [
  "You love greeting someone new at a coffee table and making an intro.",
  "You know great local spots for relaxed founder gatherings.",
  "You follow through on promised intros within two days.",
  "You enjoy teaming up with your Regional Connector and nearby leads.",
] as const;

function buildSeatFromPosition(position: Position): Seat {
  if (position.area === "city") {
    const regionName = position.region ? REGION_NAME_BY_ID.get(position.region) : undefined;
    const where = CITY_WHERE[position.id] ?? `${position.title.replace(/ Lead$/, "")}, Colorado`;
    const placeShort = where.split(",")[0]!;
    return {
      id: position.id,
      title: position.title,
      kind: "city",
      ...(regionName ? { region: regionName } : {}),
      eyebrow: regionName ? `${regionName} · City Lead` : "Local City Lead",
      where,
      one_liner: `Build a warm, welcoming local circle for founders around ${placeShort} through casual coffees and helpful introductions.`,
      do: [...position.what_you_do],
      bring: [...CITY_HOST_BRING],
      rules_extra: [],
      extra_courses: [],
    };
  }

  const meta = EXTRA_SEAT_META[position.id as keyof typeof EXTRA_SEAT_META];
  if (!meta || !meta.oneLiner) {
    throw new Error(`Missing role guide metadata for seat "${position.id}"`);
  }
  return {
    id: position.id,
    title: position.title,
    kind: position.area,
    eyebrow: meta.eyebrow,
    where: meta.where,
    one_liner: meta.oneLiner,
    do: [...position.what_you_do],
    bring: [...meta.bring],
    rules_extra: [],
    extra_courses: [],
  };
}

/**
 * All 33 open seat records: the 8 kit-synced seats from data/positions/*.yaml
 * verbatim, plus derived Seat entries for the remaining 25 seats from positions.yaml.
 */
export function loadAllSeats(positions: readonly Position[]): Seat[] {
  const kitById = new Map(loadSeats().map((s) => [s.id, s] as const));
  return positions.map((pos) => kitById.get(pos.id) ?? buildSeatFromPosition(pos));
}

/**
 * Selects a compact set of peer seats for <OtherSeats> so each role guide page
 * stays focused and comfortably under the 700-word <main> budget.
 */
export function peerSeatsFor(current: Seat, allSeats: readonly Seat[], positions: readonly Position[]): Seat[] {
  const seatById = new Map(allSeats.map((s) => [s.id, s] as const));
  const posById = new Map(positions.map((p) => [p.id, p] as const));
  const currentPos = posById.get(current.id);
  const pick = (ids: readonly string[]) =>
    ids
      .filter((id) => id !== current.id)
      .map((id) => seatById.get(id))
      .filter((s): s is Seat => s !== undefined);

  if (current.kind === "region") {
    return pick([
      "slack-community-lead",
      "photon-mountain-connector",
      "fluxon-ridge-connector",
      "plasma-prairie-connector",
      "neuron-basin-connector",
      "graviton-upland-connector",
      "therma-mesa-connector",
      "zeolite-plateau-connector",
    ]);
  }
  if (current.kind === "community") {
    return pick([
      "slack-community-lead",
      "linkedin-network-captain",
      "community-organizer",
      "photon-mountain-connector",
      "fluxon-ridge-connector",
      "plasma-prairie-connector",
    ]);
  }
  if (current.kind === "city") {
    const regionId = currentPos?.region;
    const sameRegion = regionId
      ? positions.filter((p) => p.region === regionId && p.id !== current.id).map((p) => p.id)
      : [];
    return pick([...sameRegion, "community-organizer", "slack-community-lead"]).slice(0, 6);
  }
  // project (Repo Maintainers)
  return pick([
    "events-maintainer",
    "investors-maintainer",
    "perks-maintainer",
    "resources-maintainer",
    "startups-maintainer",
    "website-maintainer",
    "slack-community-lead",
  ]);
}
