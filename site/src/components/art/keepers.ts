// Look anchors for the three keepers, from art/DIRECTION.md ("The keepers").
// Who each keeper is lives in data/team/dwarves.yaml; this file holds only what
// the art needs: the kind of folk, the color anchor, and where the light sits.
// All three are Hero Agents powered by AI and run by Colorado Startups.
import type { AmbientClipId } from "../media/rive-scenes";

export type KeeperId = "communitas" | "resourcus" | "publicus";

export interface KeeperArt {
  kind: "dwarf" | "gnome";
  /** CSS color for the placeholder ring and small-portrait glow. */
  anchor: string;
  /** Where the keeper's lantern sits in the large portrait, as CSS percentages; null when it holds none. */
  glow: { x: string; y: string } | null;
}

/** The kind as its badge reads, on the home page and on /team/. */
export const KIND_LABELS: Record<KeeperArt["kind"], string> = { dwarf: "Dwarf", gnome: "Gnome" };

// Glow positions are read off the brand v3 portraits (brand dist/website/, decision
// 53, viewed 2026-11-15): the lantern on Communitas's pole, top left. Resourcus
// (compass and map) and Publicus (broadsheet) hold no light, so they get none.
export const KEEPERS: Record<KeeperId, KeeperArt> = {
  communitas: { kind: "dwarf", anchor: "var(--c-community)", glow: { x: "23%", y: "21%" } },
  resourcus: { kind: "gnome", anchor: "var(--c-pine)", glow: null },
  publicus: { kind: "dwarf", anchor: "var(--c-fire)", glow: null },
};

/** Alt text that names the keeper and says it is a Hero Agent. */
export function portraitAlt(id: KeeperId, name: string, title: string): string {
  return `${name}, ${title}: a Hero Agent, painted as a ${KEEPERS[id].kind}.`;
}

/**
 * Alt text for brand v3's place paintings, from the brand's own plain captions
 * (Colorado-Startups/brand data/world.yaml place_art, read 2026-11-14), so no
 * franchise word reaches the page. The crowds in them are community folk, not
 * the keepers, so these alts carry no Hero Agent line; keeper portraits do
 * (portraitAlt above). One constant per picture, so the alts never drift apart.
 */
export const PLACE_ART_ALT = {
  boulder: "The Flatirons above a sunlit sandstone, timber and solar-glass Colorado innovation campus with photonic energy arcs.",
  golden: "North and South Table Mountains above a terraced Colorado clean-energy and robotics campus in sandstone, timber and solar glass.",
  denver: "The Denver skyline behind a walled castle town, with knights on white horses and white griffins.",
  springs: "Pikes Peak's rock spires as tower aeries, with gyrocopters and a griffin.",
  fortcollins:
    "Poudre Canyon as a gnome workshop village of water wheels and round-door homes, with small dragons and mechanical striders.",
} as const;

/** The Hall picture: Golden's forge gate (brand/golden). */
export const HALL_ART_ALT = PLACE_ART_ALT.golden;

/** Each region's picture (data/regions/<id>.yaml art, brand dist/regions/<id>.jpg). RegionArt reads these. */
export const REGION_ART_ALT = {
  "photon-mountain": "The Flatirons above Boulder, a white dragon of light, angels with a prism and mirrors.",
  "space-peak": "Cheyenne Mountain above Colorado Springs, griffins, dwarves with flying machines.",
  "fusion-canyon": "The Cache la Poudre River canyon, a plasma phoenix, gnomes and halflings at a brass fusion workshop.",
  "genome-basin": "The plains east of Denver at dawn, a dawn unicorn, elf healers in glowing glass gardens.",
  "aero-plateau": "Aero Plateau: Colorado High Plains aviation plateau with horizontal-launch hangars, red sandstone outcrops, pegasi launching and Valkyries signaling with gold horns.",
  "therma-caldera": "Therma Caldera: Durango, Florida Mesa, and the San Juan Calderas with geothermal steam pools, solar arrays, sky brachiosaurs and gentle giants.",
  "helios-mesa": "Helios Mesa: Grand Mesa, Colorado National Monument, and the sunlit Grand Valley along the Colorado River with solar arrays, thermal geo-exchange pavilions, golden solar falcons, and sunward builders.",
} as const;

export type RegionArtId = keyof typeof REGION_ART_ALT;

/**
 * Each region's brand hero video loop (brand/<clip>.webm and .mp4, brand
 * v5.9.0, Decision 146). It plays over the region's matching
 * dist/regions/<region>.jpg painting on its page (RegionArt).
 */
export const REGION_CLIP: Record<RegionArtId, AmbientClipId> = {
  "photon-mountain": "region-photon-mountain",
  "space-peak": "region-space-peak",
  "fusion-canyon": "region-fusion-canyon",
  "genome-basin": "region-genome-basin",
  "aero-plateau": "region-aero-plateau",
  "therma-caldera": "region-therma-caldera",
  "helios-mesa": "region-helios-mesa",
};

/**
 * Alt text for each region's crest (brand dist/crests/<id>-512.png, v5.7.0 Prism
 * crests). The brand says to show a crest at 32 px and up; RegionChip does.
 */
export const REGION_CREST_ALT: Record<RegionArtId, string> = {
  "photon-mountain": "Photon Mountain's crest: a white-and-gold light dragon on an Aspen Gold shield.",
  "space-peak": "Space Peak's crest: a golden eagle griffin under a white star on a Bluebird and Columbine shield.",
  "fusion-canyon": "Fusion Canyon's crest: a plasma phoenix with a white-gold star on an Alpenglow shield.",
  "genome-basin": "Genome Basin's crest: a dawn unicorn on a Hanging Lake shield.",
  "aero-plateau": "Aero Plateau's crest: a pegasus on a Red Rocks shield.",
  "therma-caldera": "Therma Caldera's crest: a sky brachiosaur on a Meadow shield.",
  "helios-mesa": "Helios Mesa's crest: a golden solar falcon on a Bluebird shield.",
};

/** Art key for a region's crest (art-assets.ts brandArt). */
export const regionCrestKey = (id: RegionArtId) => `brand/${id}-512`;

/** A region scene's alt. Throws for a region with no entry, so no scene ships an undisclosed alt. */
export function regionArtAlt(id: string): string {
  const alt = (REGION_ART_ALT as Readonly<Record<string, string>>)[id];
  if (!alt) throw new Error(`no REGION_ART_ALT entry for region "${id}" (components/art/keepers.ts, #761)`);
  return alt;
}

/** Art keys for a keeper's two pictures: the brand v3 portrait (960 x 1200) and its 320 x 320 crop (art-assets.ts brandArt). */
export function portraitKeys(id: KeeperId): { large: string; small: string } {
  return { large: `brand/${id}`, small: `brand/${id}-small` };
}
