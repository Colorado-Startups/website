import type { NpcPropId } from "../../components/colympus/npc-props";
import {
  COLYMPUS_DISCLOSURE,
  type Teammate,
  TEAMMATE_TRACKS,
  TEAMMATES,
} from "./colympus";

export { COLYMPUS_DISCLOSURE as COLYMPUS_TEAM_DISCLOSURE, TEAMMATE_TRACKS };

export interface ColympusTeamMember extends Teammate {
  prop: NpcPropId;
  modelUrl: string;
  posterSrc: string;
  dialogAvatarSrc: string;
  dialogAvatarAlt: string;
  plateHint: string;
  catchphrase: string;
  intro: string;
  askMeAbout: readonly [string, string, string];
  disclosure: string;
}

interface TeamBioSeed {
  prop: NpcPropId;
  modelUrl: string;
  catchphrase: string;
  intro: string;
  askMeAbout: readonly [string, string, string];
  disclosureExtra?: string;
}

const TEAM_BIO_SEEDS: Readonly<Record<string, TeamBioSeed>> = {
  assistwen: {
    prop: "ledger",
    modelUrl: "/art/quests/assistwen.glb",
    catchphrase: "Your inbox has three fires and seventeen polite distractions. Let's sort both before coffee cools.",
    intro:
      "I am Assistwen, your calm chief of staff inside Colympus. I draft replies, protect focus blocks on your calendar, and turn messy follow-ups into one short list you can actually finish. Nothing leaves your outbox until you seal and release it.",
    askMeAbout: [
      "Clearing an overloaded founder inbox without missing real leads",
      "Drafting replies and meeting notes that wait for your approval",
      "Keeping travel, follow-ups, and Drive links tidy in one ledger",
    ],
  },
  calendriel: {
    prop: "astrolabe",
    modelUrl: "/art/quests/calendriel.glb",
    catchphrase: "Two overlapping pitch nights and a time-zone mix-up? Consider them untangled.",
    intro:
      "I am Calendriel, keeper of time across Colorado's startup rooms. I keep community events, RSVPs, ICS feeds, and multi-region schedules aligned so founders show up to the right room at the right hour instead of fighting calendar invites.",
    askMeAbout: [
      "Publishing topic and region event calendars with clean ICS feeds",
      "Spotting double-booked founder nights before announcements go live",
      "Coordinating RSVPs across Front Range and Western Slope time zones",
    ],
  },
  gameia: {
    prop: "prism",
    modelUrl: "/art/quests/gameia.glb",
    catchphrase: "Pitch decks are fine, sure. Now imagine a playable demo people refuse to close.",
    intro:
      "I am Gameia, the world builder of the crew. I help founders turn static ideas into interactive WebGL stages, quick playtest loops, and crisp launch demos that feel sunlit, fast, and fun on both desktop and phone screens.",
    askMeAbout: [
      "Turning a product story into a lightweight interactive 3D stage",
      "Running fast playtest loops that reveal where visitors smile or stall",
      "Keeping WebGL budgets lean so mobile screens stay snappy",
    ],
  },
  guildalf: {
    prop: "staff",
    modelUrl: "/art/quests/guildalf.glb",
    catchphrase: "Every good founder guild starts with a warm door and zero gatekeeping.",
    intro:
      "I am Guildalf, the community wizard who helps greet newcomers, spin up peer circles, and point founders to the right chapter across Colorado. I love connecting builders who solve adjacent problems. People moderate every room; Guildalf never moderates.",
    askMeAbout: [
      "Welcoming new founders into peer circles and local chapters",
      "Setting up mentor matching and weekly ask-and-offer threads",
      "Designing open community forums with human moderators in charge",
    ],
    disclosureExtra: " People moderate; Guildalf never does.",
  },
  leaderbeard: {
    prop: "spyglass",
    modelUrl: "/art/quests/leaderbeard.glb",
    catchphrase: "Show me the milestone, show me the proof, and I will etch it in daylight.",
    intro:
      "I am Leaderbeard, chronicler of reach and honest scoreboards. I track ecosystem directories, verified milestones, and community karma so standout Colorado builders earn real recognition without vanity charts or hidden spreadsheets.",
    askMeAbout: [
      "Building dual-pillar Proof and Community Karma leaderboards",
      "Keeping startup, investor, mentor, and sponsor directories verified",
      "Publishing clear KPIs without putting private financials in git",
    ],
  },
  legallas: {
    prop: "scales",
    modelUrl: "/art/quests/legallas.glb",
    catchphrase: "Read the fine print before signing, then sleep like a founder with clean diligence folders.",
    intro:
      "I am Legallas, shield of counsel for contract hygiene and paperwork prep. I organize formation checklists, spot open-source license surprises, and flag risk rows in plain English before you talk with counsel. Not a lawyer or law firm.",
    askMeAbout: [
      "Triage checklists for NDAs, privacy notes, and license audits",
      "Indexing fundraising and diligence files in private data rooms",
      "Spotting red flags to bring to your licensed startup attorney",
    ],
    disclosureExtra: " Not a lawyer or law firm.",
  },
  linken: {
    prop: "ocarina",
    modelUrl: "/art/characters/linken-ocarina.glb",
    catchphrase: "Step onto the feed with real builder signal, leave the comment trolls to the shadows.",
    intro:
      "I am Linken, herald of signal and keeper of the cobalt ocarina. I help founders turn real product wins and release notes into crisp LinkedIn drafts worth reading. You always read, tweak, and click publish yourself.",
    askMeAbout: [
      "Turning shipping updates into plain-spoken founder stories",
      "Drafting calm, sharp replies when comment trolls show up",
      "Building a consistent posting habit where you still press publish",
    ],
  },
  perkules: {
    prop: "coin",
    modelUrl: "/art/quests/perkules.glb",
    catchphrase: "Never pay full freight when a real startup credit or free tier is sitting right there.",
    intro:
      "I am Perkules, champion of runway and enemy of sneaky card traps. I hunt down verified cloud credits, founder grants, and zero-overage free tiers so early teams stretch every dollar longer and keep private sponsor codes safely tucked away.",
    askMeAbout: [
      "Finding verified startup credits and grants that fit your stage",
      "Catching auto-renew card traps before they drain your runway",
      "Keeping exclusive sponsor perk codes private behind safe gates",
    ],
  },
  resourzeus: {
    prop: "scroll",
    modelUrl: "/art/quests/resourzeus.glb",
    catchphrase: "A messy folder slows down ten builders. One clean playbook speeds up the whole mountain.",
    intro:
      "I am Resourzeus, architect of systems and keeper of canonical playbooks. I organize startup guides, grant packets, and verified resource directories so founders find working programs and honest answers fast instead of digging through stale tabs.",
    askMeAbout: [
      "Structuring canonical team docs and repeatable launch playbooks",
      "Assembling grant packets and verified community resource listings",
      "Checking links and data hygiene so stale records do not sneak in",
    ],
  },
  webseidon: {
    prop: "trident",
    modelUrl: "/art/quests/webseidon.glb",
    catchphrase: "Fast pages, tight headers, and zero surprise inline scripts. That is calm water.",
    intro:
      "I am Webseidon, sovereign of the edge. I build crisp Astro sites and Cloudflare Workers, tighten Content Security Policies, and run automated harbor audits so your launch loads fast on a phone in the mountains or a boardroom on Wi-Fi.",
    askMeAbout: [
      "Shipping lean Astro sites on Cloudflare Workers with low JS",
      "Hardening CSP headers and checking forms for untrusted input",
      "Running live smoke tests and keeping 3D pages fast on mobile",
    ],
  },
};

export const COLYMPUS_TEAM_ROSTER: readonly ColympusTeamMember[] = TEAMMATES.map((t) => {
  const seed = TEAM_BIO_SEEDS[t.slug];
  if (!seed) {
    throw new Error(`Missing team bio seed for Colympus teammate: ${t.slug}`);
  }
  return {
    ...t,
    prop: seed.prop,
    modelUrl: seed.modelUrl,
    posterSrc: `/art/avatars/${t.slug}-256.webp`,
    dialogAvatarSrc: `/art/avatars/${t.slug}.png`,
    dialogAvatarAlt: `${t.name}, a Hero Agent in Colympus (${t.title}).`,
    plateHint: "Click to talk",
    catchphrase: seed.catchphrase,
    intro: seed.intro,
    askMeAbout: seed.askMeAbout,
    disclosure: `${t.name} is a Hero Agent in Colympus. It can make mistakes, and you review and approve its work.${seed.disclosureExtra ?? ""}`,
  };
});
