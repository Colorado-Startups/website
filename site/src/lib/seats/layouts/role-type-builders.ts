// Shared role-type layout builders for the 25 seats outside data/positions/:
// 2 Community Captains, 17 City Leads, and 6 Public Repo Maintainers.
//
// Copy rules (Decision 67, site/test/dom/l38/seats.test.ts):
// - Zero banned words (paid, pay, salary, stipend, hiring, hire, job, contributor).
// - Zero digits in copy (every number on screen is either a footnoted fact or spelled out).
// - Every map in a split sits in the split's first column (seat-split--figure).
// - Every Hero Agent mention includes "Hero Agent" in the same sentence.
import { HALL_ART_ALT, PLACE_ART_ALT, REGION_ART_ALT } from "../../../components/art/keepers";
import { APPLY_HEADING, type SeatLayout } from "../layout-types";
import type { MapRegion } from "../viz";

const REGION_ART: Readonly<Record<Exclude<MapRegion, "all">, { art: string; alt: string }>> = {
  "photon-mountain": { art: "brand/boulder", alt: PLACE_ART_ALT.boulder },
  "fluxon-ridge": { art: "brand/springs", alt: PLACE_ART_ALT.springs },
  "plasma-prairie": { art: "brand/fortcollins", alt: PLACE_ART_ALT.fortcollins },
  "neuron-basin": { art: "brand/neuron-basin", alt: REGION_ART_ALT["neuron-basin"] },
  "graviton-upland": { art: "brand/graviton-upland", alt: REGION_ART_ALT["graviton-upland"] },
  "therma-mesa": { art: "brand/therma-mesa", alt: REGION_ART_ALT["therma-mesa"] },
  "zeolite-plateau": { art: "brand/zeolite-plateau", alt: REGION_ART_ALT["zeolite-plateau"] },
};

const CITY_HOST_ART_OVERRIDE: Readonly<Record<string, { art: string; alt: string }>> = {
  "denver-host": { art: "brand/denver", alt: PLACE_ART_ALT.denver },
  "golden-host": { art: "brand/golden", alt: PLACE_ART_ALT.golden },
};

export function buildCommunityCaptainLayout(id: "linkedin-network-captain" | "community-organizer"): SeatLayout {
  const isLinkedIn = id === "linkedin-network-captain";
  return {
    hero: {
      art: "brand/golden",
      alt: HALL_ART_ALT,
      kicker: isLinkedIn ? "Online, statewide" : "Statewide, Colorado",
      pills: isLinkedIn ? ["LinkedIn Group", "Statewide"] : ["All seven regions", "Playbooks"],
      cta: "See how to apply",
    },
    sections: {
      what: {
        heading: isLinkedIn ? "Keep statewide conversations warm" : "Connect every region together",
        blocks: [
          {
            kind: "tiles",
            tiles: isLinkedIn
              ? [
                  { icon: "people", label: "Welcome new group members" },
                  { icon: "chat", label: "Spark weekly founder threads" },
                  { icon: "star", label: "Spotlight local startup wins" },
                  { icon: "handshake", label: "Make warm regional intros" },
                  { icon: "door", label: "Guide threads with kindness" },
                  { icon: "spark", label: "Pair AI tools with judgment" },
                ]
              : [
                  { icon: "compass", label: "Support all seven Connectors" },
                  { icon: "calendar", label: "Coordinate statewide meetups" },
                  { icon: "link", label: "Connect outlying Colorado towns" },
                  { icon: "handshake", label: "Share introductions warmly" },
                  { icon: "hammer", label: "Improve shared GitHub playbooks" },
                  { icon: "spark", label: "Use AI desktop apps thoughtfully" },
                ],
          },
          { kind: "bring", heading: "What you bring" },
        ],
      },
      why: {
        heading: "What you carry home",
        blocks: [
          { kind: "perks" },
          {
            kind: "split",
            left: [
              {
                kind: "map",
                region: "all",
                roleNeutral: true,
                caption: "Front Range view highlighting Photon Mountain, Plasma Prairie and Fluxon Ridge; this role serves founders statewide.",
              },
            ],
            right: [{ kind: "stats", facts: ["deloitte-hiring"] }],
          },
        ],
      },
      apply: {
        heading: "Through the bronze doors",
        blocks: [{ kind: "steps" }, { kind: "courses" }, { kind: "apply", heading: APPLY_HEADING }],
      },
    },
  };
}

export function buildCityHostLayout(
  id: string,
  regionId: Exclude<MapRegion, "all">,
  regionName: string,
  pills: readonly string[],
  cityLabel: string,
): SeatLayout {
  const art = CITY_HOST_ART_OVERRIDE[id] ?? REGION_ART[regionId];
  return {
    hero: {
      art: art.art,
      alt: art.alt,
      kicker: `${regionName} · City Lead`,
      pills,
      cta: "See how to apply",
    },
    sections: {
      what: {
        heading: `Bring ${cityLabel} founders together`,
        blocks: [
          {
            kind: "tiles",
            tiles: [
              { icon: "coffee", label: "Lead casual founder coffees" },
              { icon: "door", label: "Greet solo and new builders" },
              { icon: "handshake", label: "Make warm peer introductions" },
              { icon: "link", label: `Team up with ${regionName}` },
              { icon: "chat", label: "Invite locals into Slack" },
              { icon: "star", label: "Share hometown wins statewide" },
            ],
          },
          { kind: "bring", heading: "What you bring" },
        ],
      },
      why: {
        heading: "What you carry home",
        blocks: [
          { kind: "perks" },
          {
            kind: "split",
            left: [{ kind: "map", region: regionId, caption: `Your local circle inside ${regionName}.` }],
            right: [
              {
                kind: "bars",
                facts: ["co-volunteer-rate", "us-volunteer-rate"],
                caption: "Colorado shows up for its communities.",
              },
            ],
          },
        ],
      },
      apply: {
        heading: "Open the bronze doors",
        blocks: [{ kind: "steps" }, { kind: "courses" }, { kind: "apply", heading: APPLY_HEADING }],
      },
    },
  };
}

export function buildRepoMaintainerLayout(
  repoLabel: string,
  areaLabel: string,
  tiles: readonly { icon: "hammer" | "compass" | "calendar" | "link" | "star" | "chat" | "spark" | "people" | "handshake" | "clock"; label: string }[],
): SeatLayout {
  return {
    hero: {
      art: "brand/golden",
      alt: HALL_ART_ALT,
      kicker: "Open source, statewide",
      pills: [repoLabel, areaLabel],
      cta: "See how to apply",
    },
    sections: {
      what: {
        heading: `Steward ${areaLabel} in the open`,
        blocks: [
          { kind: "tiles", tiles },
          { kind: "bring", heading: "What you bring" },
        ],
      },
      why: {
        heading: "What you carry home",
        blocks: [
          { kind: "perks" },
          {
            kind: "split",
            left: [
              {
                kind: "map",
                region: "all",
                roleNeutral: true,
                caption: "Front Range view highlighting Photon Mountain, Plasma Prairie and Fluxon Ridge; shared public data serves every region.",
              },
            ],
            right: [
              {
                kind: "bars",
                facts: ["deloitte-skills", "deloitte-leadership"],
                caption: "Stewarding an open ecosystem builds real leadership skills.",
              },
            ],
          },
        ],
      },
      apply: {
        heading: "Step through the doors",
        blocks: [{ kind: "steps" }, { kind: "courses" }, { kind: "apply", heading: APPLY_HEADING }],
      },
    },
  };
}
