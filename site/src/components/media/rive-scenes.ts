// Typed registry for brand Rive scenes and ambient LTX clips pulled by
// scripts/brand/pull.mjs from Colorado-Startups/brand.
// Metadata matches data/brand/rive/*.json and data/brand/clips/*.json sidecars.

import { brandArtUrl } from "../art/art-assets";

export interface RiveSceneMeta {
  readonly scene: string;
  readonly src: string;
  readonly poster: string;
  readonly artboard: string;
  readonly stateMachine: string;
  readonly width: number;
  readonly height: number;
}

export const RIVE_SCENES = {
  "crest-aero-plateau": {
    scene: "crest-aero-plateau",
    src: "/art/brand/rive/crest-aero-plateau.riv",
    poster: "/art/brand/rive/crest-aero-plateau-poster.jpg",
    artboard: "Crest Aero Plateau",
    stateMachine: "Crest",
    width: 512,
    height: 512,
  },
  "crest-fusion-canyon": {
    scene: "crest-fusion-canyon",
    src: "/art/brand/rive/crest-fusion-canyon.riv",
    poster: "/art/brand/rive/crest-fusion-canyon-poster.jpg",
    artboard: "Crest Fusion Canyon",
    stateMachine: "Crest",
    width: 512,
    height: 512,
  },
  "crest-genome-basin": {
    scene: "crest-genome-basin",
    src: "/art/brand/rive/crest-genome-basin.riv",
    poster: "/art/brand/rive/crest-genome-basin-poster.jpg",
    artboard: "Crest Genome Basin",
    stateMachine: "Crest",
    width: 512,
    height: 512,
  },
  "crest-master": {
    scene: "crest-master",
    src: "/art/brand/rive/crest-master.riv",
    poster: "/art/brand/rive/crest-master-poster.jpg",
    artboard: "Crest Colorado Startups",
    stateMachine: "Crest",
    width: 512,
    height: 512,
  },
  "crest-photon-mountain": {
    scene: "crest-photon-mountain",
    src: "/art/brand/rive/crest-photon-mountain.riv",
    poster: "/art/brand/rive/crest-photon-mountain-poster.jpg",
    artboard: "Crest Photon Mountain",
    stateMachine: "Crest",
    width: 512,
    height: 512,
  },
  "crest-space-peak": {
    scene: "crest-space-peak",
    src: "/art/brand/rive/crest-space-peak.riv",
    poster: "/art/brand/rive/crest-space-peak-poster.jpg",
    artboard: "Crest Space Peak",
    stateMachine: "Crest",
    width: 512,
    height: 512,
  },
  "crest-therma-caldera": {
    scene: "crest-therma-caldera",
    src: "/art/brand/rive/crest-therma-caldera.riv",
    poster: "/art/brand/rive/crest-therma-caldera-poster.jpg",
    artboard: "Crest Therma Caldera",
    stateMachine: "Crest",
    width: 512,
    height: 512,
  },
  "crest-helios-mesa": {
    scene: "crest-helios-mesa",
    src: "/art/brand/rive/crest-helios-mesa.riv",
    poster: "/art/brand/rive/crest-helios-mesa-poster.jpg",
    artboard: "Crest Helios Mesa",
    stateMachine: "Crest",
    width: 512,
    height: 512,
  },
  "hero-golden": {
    scene: "hero-golden",
    src: "/art/brand/rive/hero-golden.riv",
    poster: "/art/brand/rive/hero-golden-poster.jpg",
    artboard: "Golden",
    stateMachine: "Hero",
    width: 1440,
    height: 720,
  },
  "keeper-communitas": {
    scene: "keeper-communitas",
    src: "/art/brand/rive/keeper-communitas.riv",
    poster: "/art/brand/rive/keeper-communitas-poster.jpg",
    artboard: "Guildalf",
    stateMachine: "Keeper",
    width: 480,
    height: 600,
  },
  "keeper-publicus": {
    scene: "keeper-publicus",
    src: "/art/brand/rive/keeper-publicus.riv",
    poster: "/art/brand/rive/keeper-publicus-poster.jpg",
    artboard: "Publicus",
    stateMachine: "Keeper",
    width: 480,
    height: 600,
  },
  "keeper-resourcus": {
    scene: "keeper-resourcus",
    src: "/art/brand/rive/keeper-resourcus.riv",
    poster: "/art/brand/rive/keeper-resourcus-poster.jpg",
    artboard: "Resourcus",
    stateMachine: "Keeper",
    width: 480,
    height: 600,
  },
} as const satisfies Record<string, RiveSceneMeta>;

export type RiveSceneId = keyof typeof RIVE_SCENES;

export interface AmbientClipMeta {
  readonly clip: string;
  readonly webm: string;
  readonly mp4: string;
  readonly poster: string;
  readonly width: number;
  readonly height: number;
}

export const AMBIENT_CLIPS = {
  photonics: {
    clip: "photonics",
    webm: "/art/brand/photonics.webm",
    mp4: "/art/brand/photonics.mp4",
    poster: brandArtUrl("brand/boulder", 1440),
    width: 1280,
    height: 640,
  },
  fusion: {
    clip: "fusion",
    webm: "/art/brand/fusion.webm",
    mp4: "/art/brand/fusion.mp4",
    poster: brandArtUrl("brand/fortcollins", 1440),
    width: 1280,
    height: 640,
  },
  space: {
    clip: "space",
    webm: "/art/brand/space.webm",
    mp4: "/art/brand/space.mp4",
    poster: brandArtUrl("brand/springs", 1440),
    width: 1280,
    height: 640,
  },
  "region-photon-mountain": {
    clip: "region-photon-mountain",
    webm: "/art/brand/region-photon-mountain.webm",
    mp4: "/art/brand/region-photon-mountain.mp4",
    poster: brandArtUrl("brand/photon-mountain", 1440),
    width: 1280,
    height: 640,
  },
  "region-fusion-canyon": {
    clip: "region-fusion-canyon",
    webm: "/art/brand/region-fusion-canyon.webm",
    mp4: "/art/brand/region-fusion-canyon.mp4",
    poster: brandArtUrl("brand/fusion-canyon", 1440),
    width: 1280,
    height: 640,
  },
  "region-space-peak": {
    clip: "region-space-peak",
    webm: "/art/brand/region-space-peak.webm",
    mp4: "/art/brand/region-space-peak.mp4",
    poster: brandArtUrl("brand/space-peak", 1440),
    width: 1280,
    height: 640,
  },
  "region-therma-caldera": {
    clip: "region-therma-caldera",
    webm: "/art/brand/region-therma-caldera.webm",
    mp4: "/art/brand/region-therma-caldera.mp4",
    poster: brandArtUrl("brand/therma-caldera", 1440),
    width: 1280,
    height: 640,
  },
  "region-helios-mesa": {
    clip: "region-helios-mesa",
    webm: "/art/brand/region-helios-mesa.webm",
    mp4: "/art/brand/region-helios-mesa.mp4",
    poster: brandArtUrl("brand/helios-mesa", 1440),
    width: 1280,
    height: 640,
  },
  "region-aero-plateau": {
    clip: "region-aero-plateau",
    webm: "/art/brand/region-aero-plateau.webm",
    mp4: "/art/brand/region-aero-plateau.mp4",
    poster: brandArtUrl("brand/aero-plateau", 1440),
    width: 1280,
    height: 640,
  },
  "region-genome-basin": {
    clip: "region-genome-basin",
    webm: "/art/brand/region-genome-basin.webm",
    mp4: "/art/brand/region-genome-basin.mp4",
    poster: brandArtUrl("brand/genome-basin", 1440),
    width: 1280,
    height: 640,
  },
  "crest-aero-plateau": {
    clip: "crest-aero-plateau",
    webm: "/art/brand/crest-aero-plateau.webm",
    mp4: "/art/brand/crest-aero-plateau.mp4",
    poster: "/art/brand/crest-aero-plateau-poster.jpg",
    width: 768,
    height: 768,
  },
  "crest-fusion-canyon": {
    clip: "crest-fusion-canyon",
    webm: "/art/brand/crest-fusion-canyon.webm",
    mp4: "/art/brand/crest-fusion-canyon.mp4",
    poster: "/art/brand/crest-fusion-canyon-poster.jpg",
    width: 768,
    height: 768,
  },
  "crest-genome-basin": {
    clip: "crest-genome-basin",
    webm: "/art/brand/crest-genome-basin.webm",
    mp4: "/art/brand/crest-genome-basin.mp4",
    poster: "/art/brand/crest-genome-basin-poster.jpg",
    width: 768,
    height: 768,
  },
  "crest-master": {
    clip: "crest-master",
    webm: "/art/brand/crest-master.webm",
    mp4: "/art/brand/crest-master.mp4",
    poster: "/art/brand/crest-master-poster.jpg",
    width: 768,
    height: 768,
  },
  "crest-photon-mountain": {
    clip: "crest-photon-mountain",
    webm: "/art/brand/crest-photon-mountain.webm",
    mp4: "/art/brand/crest-photon-mountain.mp4",
    poster: "/art/brand/crest-photon-mountain-poster.jpg",
    width: 768,
    height: 768,
  },
  "crest-space-peak": {
    clip: "crest-space-peak",
    webm: "/art/brand/crest-space-peak.webm",
    mp4: "/art/brand/crest-space-peak.mp4",
    poster: "/art/brand/crest-space-peak-poster.jpg",
    width: 768,
    height: 768,
  },
  "crest-therma-caldera": {
    clip: "crest-therma-caldera",
    webm: "/art/brand/crest-therma-caldera.webm",
    mp4: "/art/brand/crest-therma-caldera.mp4",
    poster: "/art/brand/crest-therma-caldera-poster.jpg",
    width: 768,
    height: 768,
  },
  "crest-helios-mesa": {
    clip: "crest-helios-mesa",
    webm: "/art/brand/crest-helios-mesa.webm",
    mp4: "/art/brand/crest-helios-mesa.mp4",
    poster: "/art/brand/crest-helios-mesa-poster.jpg",
    width: 768,
    height: 768,
  },
} as const satisfies Record<string, AmbientClipMeta>;

export type AmbientClipId = keyof typeof AMBIENT_CLIPS;
