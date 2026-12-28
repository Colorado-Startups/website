// All 33 seat page layouts (lane L38 expanded to full coverage):
// - 8 original layouts (Slack Basecamp Captain + 7 Regional Connectors)
// - 2 additional Community Captain layouts
// - 17 City Host layouts
// - 6 Public Repo Maintainer layouts
//
// Each page answers three questions: what you do, why it matters, how to apply.
// SeatLayout keys the sections by question, and SECTION_ORDER fixes the order.
import type { ApplyRoleId } from "@cs/shared";

import { SECTION_ORDER, type Block, type SeatLayout, type SectionKey } from "./layout-types";
import { AERO_PLATEAU_CONNECTOR } from "./layouts/graviton-upland-connector";
import { FUSION_CANYON_CONNECTOR } from "./layouts/plasma-prairie-connector";
import { GENOME_BASIN_CONNECTOR } from "./layouts/neuron-basin-connector";
import { HELIOS_MESA_CONNECTOR } from "./layouts/zeolite-plateau-connector";
import { PHOTON_MOUNTAIN_CONNECTOR } from "./layouts/photon-mountain-connector";
import {
  buildCityHostLayout,
  buildCommunityCaptainLayout,
  buildRepoMaintainerLayout,
} from "./layouts/role-type-builders";
import { SLACK_COMMUNITY_LEAD } from "./layouts/slack-community-lead";
import { SPACE_PEAK_CONNECTOR } from "./layouts/fluxon-ridge-connector";
import { THERMA_CALDERA_CONNECTOR } from "./layouts/therma-mesa-connector";
import { COURSES_REF } from "./sources";

export { SECTION_ORDER, type Block, type SeatLayout, type SectionKey } from "./layout-types";

/** The kicker over each section's heading: the question it answers. */
export const SECTION_KICKERS: Readonly<Record<SectionKey, string>> = {
  what: "What you do",
  why: "Why it matters",
  apply: "How to apply",
};

/** The anchor the hero button and the site's links jump to: the apply section, which opens with the steps. */
export const HOW_TO_APPLY = "how-to-apply";

export const SEAT_LAYOUTS: Readonly<Record<ApplyRoleId, SeatLayout>> = {
  // Community Captains (3)
  "slack-community-lead": SLACK_COMMUNITY_LEAD,
  "linkedin-network-captain": buildCommunityCaptainLayout("linkedin-network-captain"),
  "community-organizer": buildCommunityCaptainLayout("community-organizer"),

  // Regional Connectors (7)
  "photon-mountain-connector": PHOTON_MOUNTAIN_CONNECTOR,
  "plasma-prairie-connector": FUSION_CANYON_CONNECTOR,
  "fluxon-ridge-connector": SPACE_PEAK_CONNECTOR,
  "neuron-basin-connector": GENOME_BASIN_CONNECTOR,
  "graviton-upland-connector": AERO_PLATEAU_CONNECTOR,
  "therma-mesa-connector": THERMA_CALDERA_CONNECTOR,
  "zeolite-plateau-connector": HELIOS_MESA_CONNECTOR,

  // City Hosts (17)
  "boulder-host": buildCityHostLayout("boulder-host", "photon-mountain", "Photon Mountain", ["Boulder", "Photon Mountain"], "Boulder"),
  "denver-host": buildCityHostLayout("denver-host", "photon-mountain", "Photon Mountain", ["Denver", "RiNo", "Photon Mountain"], "Denver"),
  "golden-host": buildCityHostLayout("golden-host", "photon-mountain", "Photon Mountain", ["Golden", "Arvada", "Photon Mountain"], "Golden and Arvada"),
  "downtown-springs-host": buildCityHostLayout("downtown-springs-host", "fluxon-ridge", "Fluxon Ridge", ["Downtown Springs", "Westside"], "Downtown Springs"),
  "north-springs-host": buildCityHostLayout("north-springs-host", "fluxon-ridge", "Fluxon Ridge", ["Northgate", "InterQuest", "Briargate"], "North Springs"),
  "south-springs-host": buildCityHostLayout("south-springs-host", "fluxon-ridge", "Fluxon Ridge", ["South Springs", "Fountain"], "South Springs"),
  "fort-collins-host": buildCityHostLayout("fort-collins-host", "plasma-prairie", "Plasma Prairie", ["Fort Collins", "Old Town"], "Fort Collins"),
  "loveland-host": buildCityHostLayout("loveland-host", "plasma-prairie", "Plasma Prairie", ["Loveland", "Berthoud"], "Loveland"),
  "windsor-host": buildCityHostLayout("windsor-host", "plasma-prairie", "Plasma Prairie", ["Windsor", "Timnath", "Severance"], "Windsor"),
  "aurora-host": buildCityHostLayout("aurora-host", "neuron-basin", "Neuron Basin", ["Aurora", "Fitzsimons"], "Aurora"),
  "glendale-host": buildCityHostLayout("glendale-host", "neuron-basin", "Neuron Basin", ["Glendale", "Cherry Hills Village"], "Glendale"),
  "centennial-host": buildCityHostLayout("centennial-host", "graviton-upland", "Graviton Upland", ["Centennial", "Greenwood Village"], "Centennial"),
  "lone-tree-host": buildCityHostLayout("lone-tree-host", "graviton-upland", "Graviton Upland", ["Lone Tree", "High Plains"], "Lone Tree"),
  "bayfield-host": buildCityHostLayout("bayfield-host", "therma-mesa", "Therma Mesa", ["Bayfield", "Pagosa Springs"], "Bayfield"),
  "durango-host": buildCityHostLayout("durango-host", "therma-mesa", "Therma Mesa", ["Durango", "Animas Valley"], "Durango"),
  "grand-junction-host": buildCityHostLayout("grand-junction-host", "zeolite-plateau", "Zeolite Plateau", ["Grand Junction", "Grand Valley"], "Grand Junction"),
  "fruita-host": buildCityHostLayout("fruita-host", "zeolite-plateau", "Zeolite Plateau", ["Fruita", "Palisade"], "Fruita"),

  // Public Repo Maintainers (6)
  "events-maintainer": buildRepoMaintainerLayout("Colorado-Startups/events", "Events directory", [
    { icon: "calendar", label: "Review submitted meetups" },
    { icon: "clock", label: "Keep calendar feeds current" },
    { icon: "spark", label: "Use AI desktop tools" },
    { icon: "link", label: "Connect regional calendars" },
    { icon: "chat", label: "Help event organizers" },
    { icon: "star", label: "Spotlight demo days" },
  ]),
  "investors-maintainer": buildRepoMaintainerLayout("Colorado-Startups/investor-leaderboard", "Investors Leaderboard", [
    { icon: "compass", label: "Review firm and fund updates" },
    { icon: "hammer", label: "Keep directory records clean" },
    { icon: "spark", label: "Verify with AI desktop tools" },
    { icon: "link", label: "Check primary public sources" },
    { icon: "people", label: "Stay neutral and transparent" },
    { icon: "star", label: "Keep listings current" },
  ]),
  "perks-maintainer": buildRepoMaintainerLayout("Colorado-Startups/perks", "Perks and credits", [
    { icon: "star", label: "Verify startup credit offers" },
    { icon: "clock", label: "Run freshness checks" },
    { icon: "spark", label: "Flag surprise trap warnings" },
    { icon: "hammer", label: "Review Perks and Perkules PRs" },
    { icon: "link", label: "Link official program pages" },
    { icon: "people", label: "Help founders save runway" },
  ]),
  "resources-maintainer": buildRepoMaintainerLayout("Colorado-Startups/resources", "Startup Resources", [
    { icon: "compass", label: "Review new resource entries" },
    { icon: "link", label: "Catch broken program links" },
    { icon: "spark", label: "Pair with Resourcus, Hero Agent" },
    { icon: "hammer", label: "Keep categories clear" },
    { icon: "people", label: "Spot missing local programs" },
    { icon: "chat", label: "Answer listing questions" },
  ]),
  "startups-maintainer": buildRepoMaintainerLayout("Colorado-Startups/startup-leaderboard", "Startups Leaderboard", [
    { icon: "star", label: "Review company nominations" },
    { icon: "compass", label: "Verify public company details" },
    { icon: "spark", label: "Use AI desktop tools" },
    { icon: "hammer", label: "Keep directory schemas tidy" },
    { icon: "link", label: "Check official startup sites" },
    { icon: "people", label: "Celebrate every region" },
  ]),
  "website-maintainer": buildRepoMaintainerLayout("Colorado-Startups/website", "Public website", [
    { icon: "hammer", label: "Review public pull requests" },
    { icon: "compass", label: "Tag good first issues" },
    { icon: "chat", label: "Turn ideas into clear issues" },
    { icon: "spark", label: "Pair GitHub with AI apps" },
    { icon: "people", label: "Welcome new builders kindly" },
    { icon: "star", label: "Keep pages fast and clear" },
  ]),
};

/** True for a seat id that has a layout here. */
export function hasLayout(id: string): id is ApplyRoleId {
  return Object.hasOwn(SEAT_LAYOUTS, id);
}

/** Every source ref a layout cites, in page order: fact ids, and COURSES_REF where the course table sits. */
export function layoutRefs(layout: SeatLayout): string[] {
  const refs: string[] = [];
  const walk = (blocks: readonly Block[]) => {
    for (const block of blocks) {
      if (block.kind === "bars" || block.kind === "stats") refs.push(...block.facts);
      else if (block.kind === "courses") refs.push(COURSES_REF);
      else if (block.kind === "split") {
        walk(block.left);
        walk(block.right);
      }
    }
  };
  for (const key of SECTION_ORDER) walk(layout.sections[key].blocks);
  return refs;
}
