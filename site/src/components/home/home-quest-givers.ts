// Roster data for the 5 full-body 3D homepage bottom quest givers:
// Connect your AI (Webseidon), Contribute (Guildalf), Search the website
// (Assistwen), Ask Resourcus (Resourzeus), and Join Colympus (Gameia).
// Zero zod/three imports so up-front JS stays minimal.
import type { NpcPropId } from "../colympus/npc-props";

export type HomeQuestGiverKind = "connect" | "contribute" | "search" | "resourcus" | "colympus";

export interface HomeQuestGiverItem {
  kind: HomeQuestGiverKind;
  instanceId: string;
  slug: string;
  name: string;
  title: string;
  prop: NpcPropId;
  modelUrl: string;
  posterSrc: string;
  giverLabel: string;
  dialogAvatarAlt: string;
  questBadge: string;
  questTitle: string;
  questDialogue: string;
  summary: string;
  plateHint: string;
  ctaHref: string;
  ctaLabel: string;
}

export const HOME_QUEST_GIVERS: readonly HomeQuestGiverItem[] = [
  {
    kind: "connect",
    instanceId: "home-connect",
    slug: "webseidon",
    name: "Webseidon",
    title: "Sovereign of Edge",
    prop: "trident",
    modelUrl: "/art/quests/webseidon.glb",
    posterSrc: "/art/avatars/webseidon-256.webp",
    giverLabel: "Webseidon · Hero Agent",
    dialogAvatarAlt: "Webseidon, a Hero Agent standing watch over the keyless MCP endpoint in a sunlit crest frame.",
    questBadge: "MCP Quest",
    questTitle: "Connect your AI",
    questDialogue: "Hook up any MCP-compatible AI app to live Colorado startup data. Free, with no API key.",
    summary: "Works with any MCP-compatible AI app. Free, no key.",
    plateHint: "Quest: Connect your AI",
    ctaHref: "/connect/",
    ctaLabel: "How to connect",
  },
  {
    kind: "contribute",
    instanceId: "home-contribute",
    slug: "guildalf",
    name: "Guildalf",
    title: "Community Wizard",
    prop: "staff",
    modelUrl: "/art/quests/guildalf.glb",
    posterSrc: "/art/avatars/guildalf-256.webp",
    giverLabel: "Guildalf · Hero Agent",
    dialogAvatarAlt: "Guildalf, a Hero Agent guiding open-source contributors in a sunlit crest frame.",
    questBadge: "Open Source Quest",
    questTitle: "Contribute",
    questDialogue: "Pick up a good first issue, join a discussion, or send a pull request to help build the commons.",
    summary: "Good first issues, Discussions, and open-source PRs.",
    plateHint: "Quest: Contribute",
    ctaHref: "/contribute/",
    ctaLabel: "Start contributing",
  },
  {
    kind: "search",
    instanceId: "home-search",
    slug: "assistwen",
    name: "Assistwen",
    title: "Chief of Staff",
    prop: "ledger",
    modelUrl: "/art/quests/assistwen.glb",
    posterSrc: "/art/avatars/assistwen-256.webp",
    giverLabel: "Assistwen · Hero Agent",
    dialogAvatarAlt: "Assistwen, a Hero Agent helping visitors search Colorado Startups in a sunlit crest frame.",
    questBadge: "Search Quest",
    questTitle: "Search the website",
    questDialogue: "Tell me what you need and I will pull matching resources, companies, guides, and events.",
    summary: "Search resources, companies, guides, and events.",
    plateHint: "Quest: Search",
    ctaHref: "/ask/",
    ctaLabel: "Open Search",
  },
  {
    kind: "resourcus",
    instanceId: "home-resourcus",
    slug: "resourzeus",
    name: "Resourzeus",
    title: "Open Data Keeper",
    prop: "scroll",
    modelUrl: "/art/quests/resourzeus.glb",
    posterSrc: "/art/avatars/resourzeus-256.webp",
    giverLabel: "Resourzeus · Hero Agent",
    dialogAvatarAlt: "Resourzeus, a Hero Agent pointing founders to Ask Resourcus in a sunlit crest frame.",
    questBadge: "Open Data Quest",
    questTitle: "Ask Resourcus",
    questDialogue: "Bring a question about Colorado programs, workspaces, or funding paths and jump straight into Resourcus.",
    summary: "Jump straight to Resourcus for founder Q&A.",
    plateHint: "Quest: Ask Resourcus",
    ctaHref: "/ask/#resourcus",
    ctaLabel: "Ask Resourcus",
  },
  {
    kind: "colympus",
    instanceId: "home-colympus",
    slug: "gameia",
    name: "Gameia",
    title: "World Builder",
    prop: "prism",
    modelUrl: "/art/quests/gameia.glb",
    posterSrc: "/art/avatars/gameia-256.webp",
    giverLabel: "Gameia · Hero Agent",
    dialogAvatarAlt: "Gameia, a Hero Agent inviting founders into Colympus in a sunlit crest frame.",
    questBadge: "Colympus Quest",
    questTitle: "Join Colympus",
    questDialogue: "Step into the $0 desktop coworking space with the Founders Guild and 10 open-source Hero Agents.",
    summary: "$0 desktop coworking, Founders Guild, and 10 Hero Agents.",
    plateHint: "Quest: Join Colympus",
    ctaHref: "/colympus/",
    ctaLabel: "Explore Colympus",
  },
];
