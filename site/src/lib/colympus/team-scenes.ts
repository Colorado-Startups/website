import { brandArt, type BrandArt } from "../../components/art/art-assets";
import { COLYMPUS_TEAM_ROSTER } from "./team-bios";

export const TEAM_SCENES_DISCLOSURE =
  "All six behind-the-scenes tableaux are original AI-generated illustrations created with FIBO 2.0 (Bria) for Colorado Startups, featuring the 10 Colympus Hero Agents. They are not photographs or real people.";

export interface TeamSceneCastMember {
  slug: string;
  name: string;
  title: string;
  href: string;
}

export interface TeamScene {
  slug: string;
  artKey: string;
  title: string;
  caption: string;
  alt: string;
  cast: readonly TeamSceneCastMember[];
  art: BrandArt;
}

interface TeamSceneSeed {
  slug: string;
  title: string;
  caption: string;
  alt: string;
  cast: readonly string[];
}

const ROSTER_BY_SLUG = new Map(COLYMPUS_TEAM_ROSTER.map((member) => [member.slug, member]));

const TEAM_SCENE_SEEDS: readonly TeamSceneSeed[] = [
  {
    slug: "incubator-standup",
    title: "Morning Standup at the Foothills House",
    caption:
      "Guildalf promised a 15-minute standup. Gameia floated a playable 3D prism, Resourzeus brought four binders of playbooks, and Webseidon is still negotiating with a knot of Ethernet cables.",
    alt: "AI-generated illustration of four Colympus Hero Agents (Guildalf, Gameia, Webseidon, and Resourzeus) gathered in a sunlit Colorado foothills house living room with the Flatirons outside, sticky notes, a floating golden prism, tangled cables, and towering playbook binders.",
    cast: ["guildalf", "gameia", "webseidon", "resourzeus"],
  },
  {
    slug: "demo-day-pitch",
    title: "Demo Day Slide Meltdown",
    caption:
      "Linken brought a cobalt ocarina as a slide clicker and discovered the rocket diagram tilts sideways on stage. Backstage, Perkules guards the coin stack and watches the runway hourglass.",
    alt: "AI-generated illustration of Linken looking startled on a sunlit Colorado auditorium stage beside a tilted cartoon rocket sketch and loading ring while Perkules peeks from behind the blue curtain holding a golden vault key, coins, and checking a sand hourglass.",
    cast: ["linken", "perkules"],
  },
  {
    slug: "whiteboard-algorithm",
    title: "The Three-Hour Whiteboard Debate",
    caption:
      "Three hours, four markers, and one spiral flowchart later, Resourzeus insists the extra loop unlocks synergy, Leaderbeard points to a single arrow going up, and Legallas circles the assumptions in red.",
    alt: "AI-generated illustration of Resourzeus, Leaderbeard, and Legallas debating an elaborate spiral flowchart on a sunlit glass whiteboard in a Colorado co-working studio overlooking golden autumn aspens and snowy mountain peaks.",
    cast: ["resourzeus", "leaderbeard", "legallas"],
  },
  {
    slug: "pearl-street-vc-room",
    title: "The Giant Term-Sheet Redline",
    caption:
      "The draft term sheet rolled cleanly past the conference room door. Assistwen color-coded every tab, Legallas sharpened a red quill for page forty-two, and Perkules anchored the curling end with gold coins.",
    alt: "AI-generated illustration of Assistwen, Legallas, and Perkules in a sunlit sandstone Boulder boardroom overlooking the Flatirons, examining a comically long parchment scroll covered in red markup lines and wax seals weighed down by Perkules's gold coins.",
    cast: ["assistwen", "legallas", "perkules"],
  },
  {
    slug: "garage-server-crunch",
    title: "Sunrise Crunch in the Mountain Garage",
    caption:
      "The overnight launch sprint lasted until the Front Range glowed peach. Webseidon tuned the edge racks with a trident, Gameia spun up a miniature mountain hologram, and Calendriel held up her astrolabe to prove it is officially morning.",
    alt: "AI-generated illustration of Webseidon, Gameia, and Calendriel inside a sunlit Colorado mountain timber garage at golden-pink sunrise with glowing sky-blue edge server racks, empty coffee mugs, a laptop mountain hologram, and a golden astrolabe raised toward the open morning doorway.",
    cast: ["webseidon", "gameia", "calendriel"],
  },
  {
    slug: "incubator-couch-group",
    title: "All Ten Hero Agents on One Incubator Couch",
    caption:
      "One undersized sofa, ten Hero Agents, too many coffee mugs, and zero regrets. Somehow everyone fits long enough to ship the sprint and smile for the team photo.",
    alt: "AI-generated illustration of all ten Colympus Hero Agents (Assistwen, Calendriel, Gameia, Guildalf, Leaderbeard, Legallas, Linken, Perkules, Resourzeus, and Webseidon) joyfully crammed onto one cozy undersized sofa in a sunlit Colorado living room with snow-capped peaks outside.",
    cast: [
      "assistwen",
      "calendriel",
      "gameia",
      "guildalf",
      "leaderbeard",
      "legallas",
      "linken",
      "perkules",
      "resourzeus",
      "webseidon",
    ],
  },
];

export const TEAM_SCENES: readonly TeamScene[] = TEAM_SCENE_SEEDS.map((seed) => {
  const artKey = `brand/scene-${seed.slug}`;
  const art = brandArt(artKey);
  if (!art) {
    throw new Error(`Missing pulled brand art for team scene: ${artKey}. Run npm run brand:pull.`);
  }
  const cast = seed.cast.map((slug) => {
    const member = ROSTER_BY_SLUG.get(slug);
    if (!member) {
      throw new Error(`Unknown Hero Agent slug in team scene ${seed.slug}: ${slug}`);
    }
    return {
      slug: member.slug,
      name: member.name,
      title: member.title,
      href: `#teammate-${member.slug}`,
    };
  });
  return {
    slug: seed.slug,
    artKey,
    title: seed.title,
    caption: seed.caption,
    alt: seed.alt,
    cast,
    art,
  };
});
