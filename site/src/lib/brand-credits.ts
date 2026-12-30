// Credits for the brand pictures on the site. The place pictures come first,
// from the brand's own record (Colorado-Startups/brand data/world.yaml
// place_art and dist/README.md, at the tag in brand.lock.json). Each picture is
// AI-made from a real photo; the photo credit, model record, and AI-made label
// ride in the file metadata and brand README (decisions 46 and 101). /credits/ renders this list.
export const BRAND_CREDITS_URL = "https://github.com/Colorado-Startups/brand/blob/main/dist/README.md";

export interface PlaceCredit {
  town: string;
  region: string;
  credit: string;
  made: string;
}

const FIBO_PLACE = "AI-made with FIBO 2.0.";
const CONTRIBUTOR_PLACE = "AI-made Solarpunk Frontier artwork (see brand credits).";

export const PLACE_CREDITS: Record<"boulder" | "golden" | "denver" | "springs" | "fortcollins", PlaceCredit> = {
  boulder: { town: "Boulder", region: "Photon Mountain", credit: "Public-domain photo by Jimbo Herndan, edited", made: CONTRIBUTOR_PLACE },
  golden: { town: "Golden", region: "Photon Mountain", credit: "Photo by James St. John, CC BY 2.0, edited", made: CONTRIBUTOR_PLACE },
  denver: { town: "Denver", region: "Photon Mountain", credit: "Photo by Rich Keen / DPRA for USFWS Mountain-Prairie, CC BY 2.0, edited", made: FIBO_PLACE },
  springs: { town: "Colorado Springs", region: "Fluxon Ridge", credit: "Photo by Huttarl, CC BY 2.5, edited", made: FIBO_PLACE },
  fortcollins: { town: "Fort Collins", region: "Plasma Prairie", credit: "Photo by Charles Willgren, CC BY 2.0, edited", made: FIBO_PLACE },
};

/**
 * The brand's website art, also on the site (brand dist/website/ and dist/logo/
 * README, at the tag in brand.lock.json, read 2026-11-15; crests/ and social/
 * added at v4.3.0). None starts from a
 * photo, so none owes a photo credit. Each keeper row says it is a Hero Agent
 * (.claude/rules/ai-disclosure.md). `names` are the pulled file names.
 */
export interface WebsiteArtCredit {
  names: readonly string[];
  picture: string;
  made: string;
}

const TEXT_TO_IMAGE = "AI-made with FIBO 2.0, text to image. No source photo.";
const GEMINI_IMAGE = "AI-made with Gemini Image Generation, text to image. No source photo.";
const SHIELD_EDIT = "AI-made with FIBO 2.0, an edit of the 2014 Colorado Startups shield.";
const CREST_EDIT = "AI-made with FIBO 2.0, an edit of the master crest, itself an edit of the 2014 shield.";

export const WEBSITE_ART_CREDITS: readonly WebsiteArtCredit[] = [
  { names: ["communitas", "communitas-small"], picture: "Guildalf, a Hero Agent, painted as a mountain wizard with a glowing brass lantern staff.", made: GEMINI_IMAGE },
  { names: ["resourcus", "resourcus-small"], picture: "Resourcus, a Hero Agent, painted as a gnome mapkeeper.", made: TEXT_TO_IMAGE },
  { names: ["publicus", "publicus-small"], picture: "Publicus, a Hero Agent, painted as a dwarf herald.", made: TEXT_TO_IMAGE },
  { names: ["passage"], picture: "The 404 scene: a cog railway in a pink-granite passage ends at a blank wall.", made: TEXT_TO_IMAGE },
  { names: ["founders"], picture: "Founders build a glowing fusion core in a red sandstone workshop.", made: TEXT_TO_IMAGE },
  { names: ["guides"], picture: "Two founders plan a route on a picture map, in a study above Denver and the Front Range.", made: TEXT_TO_IMAGE },
  { names: ["stone"], picture: "A warm sandstone tile. The page backgrounds' three texture tiles are made from it.", made: TEXT_TO_IMAGE },
  { names: ["emblem-512"], picture: "The crest: the shield as a winged crest in royal-blue enamel and gold.", made: SHIELD_EDIT },
  {
    names: ["l0-trailhead", "l1-foothills", "l2-basecamp", "l3-timberline", "l4-alpine", "l5-14er"],
    picture: "Founder ascent crest badges (Level 0 Trailhead through Level 5 14er): six vector shields with progressive feather wings and Colorado Prism hues.",
    made: "Hand-authored vector SVGs (CC0-1.0, brand decisions 131 and 143).",
  },
  { names: ["favicon", "apple-touch-icon", "icon-192", "icon-512"], picture: "The site icon: a flat navy winged shield mark on white.", made: SHIELD_EDIT },
  { names: ["photon-mountain-512"], picture: "Photon Mountain's crest: a white-and-gold light dragon on an Aspen Gold shield.", made: CREST_EDIT },
  { names: ["photon-mountain"], picture: "Photon Mountain's region scene: the Flatirons above Boulder, a white dragon of light, angels with a prism and mirrors (Photo by Arjun Gopalakrishna, CC BY 3.0, cropped and edited).", made: FIBO_PLACE },
  { names: ["fluxon-ridge-512"], picture: "Fluxon Ridge's crest: a golden eagle griffin under a white star on a Bluebird and Columbine shield.", made: CREST_EDIT },
  { names: ["fluxon-ridge"], picture: "Fluxon Ridge's region scene: Mesa Ridge and Austin Bluffs in Southern Colorado with electromagnetic fluxon launch rings, golden griffins, dwarves in brass gyrocopters and a ridge telescope.", made: TEXT_TO_IMAGE },
  { names: ["plasma-prairie-512"], picture: "Plasma Prairie's crest: a plasma phoenix with a white-gold star on an Alpenglow shield.", made: CREST_EDIT },
  { names: ["plasma-prairie"], picture: "Plasma Prairie's region scene: Front Range shortgrass prairie near Fort Collins with a brass laser-fusion plasma pavilion, a rising plasma phoenix, gnomes tuning fusion coils and halflings tending sunlit prairie gardens.", made: TEXT_TO_IMAGE },
  { names: ["neuron-basin-512"], picture: "Neuron Basin's crest: a dawn unicorn on a Hanging Lake shield.", made: CREST_EDIT },
  { names: ["neuron-basin"], picture: "Neuron Basin's region scene: the Denver Basin prairie at dawn with glowing glass bio-neural conservatories and synaptic domes, grazing bison, a dawn unicorn and elf healers tending glowing herb beds.", made: TEXT_TO_IMAGE },
  { names: ["graviton-upland-512"], picture: "Graviton Upland's crest: a pegasus on a Red Rocks shield.", made: CREST_EDIT },
  { names: ["graviton-upland"], picture: "Graviton Upland's region scene: the Cherry Creek Uplands southeast of Denver with horizontal-launch aerospace hangars, graviton lift rings, red sandstone outcrops, pegasi launching and Valkyries signaling with gold horns.", made: TEXT_TO_IMAGE },
  { names: ["therma-mesa-512"], picture: "Therma Mesa's crest: a sky brachiosaur on a Meadow shield.", made: CREST_EDIT },
  { names: ["therma-mesa"], picture: "Therma Mesa's region scene: Durango and Florida Mesa with geothermal steam pools, solar arrays, sky brachiosaurs and gentle giants.", made: TEXT_TO_IMAGE },
  { names: ["zeolite-plateau-512"], picture: "Zeolite Plateau's crest: a golden solar falcon on a Bluebird shield.", made: CREST_EDIT },
  { names: ["zeolite-plateau"], picture: "Zeolite Plateau's region scene: the Colorado Plateau and sunlit Grand Valley below Grand Mesa with crystalline zeolite atmospheric water-harvesting towers, desert solar arrays, golden solar falcons and sunward builders.", made: TEXT_TO_IMAGE },
  { names: ["link"], picture: "Linken's card: a cobalt-tunic elf scout hero on a sunlit Colorado foothills trail, in the game style.", made: GEMINI_IMAGE },
  { names: ["legallas"], picture: "Legallas's card: an elf ranger, in the game style.", made: TEXT_TO_IMAGE },
  { names: ["webseidon"], picture: "Webseidon's card: a harbor warden, in the game style.", made: TEXT_TO_IMAGE },
  { names: ["guildalf"], picture: "Guildalf's card: a mountain wizard, in the game style.", made: TEXT_TO_IMAGE },
  { names: ["assistwen"], picture: "Assistwen's card: a starlight elf steward in a sunlit crystal observatory, in the game style.", made: GEMINI_IMAGE },
  { names: ["perkules"], picture: "Perkules's card: a mountain-forge vault champion in a sandstone hall, in the game style.", made: GEMINI_IMAGE },
  { names: ["calendriel"], picture: "Calendriel's card: a starlight calendar keeper holding a golden astrolabe and sundial beside a constellation mirror basin in golden Colorado aspens, in the game style.", made: GEMINI_IMAGE },
  { names: ["knowstor"], picture: "Knowstor's card: a blue-robed alpine wisdom sage of guides and startup resources, in the game style.", made: GEMINI_IMAGE },
  { names: ["gameia"], picture: "Gameia's card: a primordial game-forge creator, in the game style.", made: GEMINI_IMAGE },
  { names: ["leaderbeard"], picture: "Leaderbeard's card: a mountain blacksmith and leaderboard keeper in a sunlit forge, in the game style.", made: GEMINI_IMAGE },
  { names: ["scene-incubator-standup"], picture: "Behind-the-scenes Hero Agents tableau: Guildalf, Gameia, Webseidon, and Knowstor in a sunlit Colorado foothills standup meeting.", made: TEXT_TO_IMAGE },
  { names: ["scene-demo-day-pitch"], picture: "Behind-the-scenes Hero Agents tableau: Linken presenting on a sunlit demo day stage while Perkules watches the runway hourglass backstage.", made: TEXT_TO_IMAGE },
  { names: ["scene-whiteboard-algorithm"], picture: "Behind-the-scenes Hero Agents tableau: Knowstor, Leaderbeard, and Legallas debating a spiral flowchart on a sunlit Boulder glass whiteboard.", made: TEXT_TO_IMAGE },
  { names: ["scene-pearl-street-vc-room"], picture: "Behind-the-scenes Hero Agents tableau: Assistwen, Legallas, and Perkules redlining a giant term-sheet scroll in a sunlit Boulder boardroom.", made: TEXT_TO_IMAGE },
  { names: ["scene-garage-server-crunch"], picture: "Behind-the-scenes Hero Agents tableau: Webseidon, Gameia, and Calendriel finishing a sunrise edge-server launch sprint in a Colorado mountain garage.", made: TEXT_TO_IMAGE },
  { names: ["scene-incubator-couch-group"], picture: "Behind-the-scenes Hero Agents tableau: all ten Colympus Hero Agents crammed onto one cozy incubator couch in a sunlit Colorado living room.", made: TEXT_TO_IMAGE },
  { names: ["karma-tier-titan"], picture: "Colympus Karma Tier mascot portrait (Titan, Aspen Gold): towering sunlit sandstone-and-gold guardian framed by white-gold prism rays.", made: TEXT_TO_IMAGE },
  { names: ["karma-tier-dwarf"], picture: "Colympus Karma Tier mascot portrait (Dwarf, Bluebird): warm-smiling Colorado Mountain Dwarf craftsperson in Bluebird enamel and brass forge gear.", made: TEXT_TO_IMAGE },
  { names: ["karma-tier-gnome"], picture: "Colympus Karma Tier mascot portrait (Gnome, Meadow): cheerful brass-goggled Gnome tinkerer in a Meadow green field coat with a surveyor's compass and blueprint.", made: TEXT_TO_IMAGE },
  { names: ["karma-tier-gremlin"], picture: "Colympus Karma Tier mascot portrait (Gremlin, Alpenglow): goofy frazzled aviation-style Gremlin in crooked goggles tangled in brass gears and splashing coffee.", made: TEXT_TO_IMAGE },
  { names: ["karma-tier-goblin"], picture: "Colympus Karma Tier mascot portrait (Goblin, Red Rocks): comedic stumbling Goblin tripping over a sandstone pebble with fake gold coins, red ribbon tape, and blank flyers.", made: TEXT_TO_IMAGE },
];
