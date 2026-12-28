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
  "crest-graviton-upland": {
    scene: "crest-graviton-upland",
    src: "/art/brand/rive/crest-graviton-upland.riv",
    poster: "/art/brand/rive/crest-graviton-upland-poster.jpg",
    artboard: "Crest Graviton Upland",
    stateMachine: "Crest",
    width: 512,
    height: 512,
  },
  "crest-plasma-prairie": {
    scene: "crest-plasma-prairie",
    src: "/art/brand/rive/crest-plasma-prairie.riv",
    poster: "/art/brand/rive/crest-plasma-prairie-poster.jpg",
    artboard: "Crest Plasma Prairie",
    stateMachine: "Crest",
    width: 512,
    height: 512,
  },
  "crest-neuron-basin": {
    scene: "crest-neuron-basin",
    src: "/art/brand/rive/crest-neuron-basin.riv",
    poster: "/art/brand/rive/crest-neuron-basin-poster.jpg",
    artboard: "Crest Neuron Basin",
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
  "crest-fluxon-ridge": {
    scene: "crest-fluxon-ridge",
    src: "/art/brand/rive/crest-fluxon-ridge.riv",
    poster: "/art/brand/rive/crest-fluxon-ridge-poster.jpg",
    artboard: "Crest Fluxon Ridge",
    stateMachine: "Crest",
    width: 512,
    height: 512,
  },
  "crest-therma-mesa": {
    scene: "crest-therma-mesa",
    src: "/art/brand/rive/crest-therma-mesa.riv",
    poster: "/art/brand/rive/crest-therma-mesa-poster.jpg",
    artboard: "Crest Therma Mesa",
    stateMachine: "Crest",
    width: 512,
    height: 512,
  },
  "crest-zeolite-plateau": {
    scene: "crest-zeolite-plateau",
    src: "/art/brand/rive/crest-zeolite-plateau.riv",
    poster: "/art/brand/rive/crest-zeolite-plateau-poster.jpg",
    artboard: "Crest Zeolite Plateau",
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
  "region-plasma-prairie": {
    clip: "region-plasma-prairie",
    webm: "/art/brand/region-plasma-prairie.webm",
    mp4: "/art/brand/region-plasma-prairie.mp4",
    poster: brandArtUrl("brand/plasma-prairie", 1440),
    width: 1280,
    height: 640,
  },
  "region-fluxon-ridge": {
    clip: "region-fluxon-ridge",
    webm: "/art/brand/region-fluxon-ridge.webm",
    mp4: "/art/brand/region-fluxon-ridge.mp4",
    poster: brandArtUrl("brand/fluxon-ridge", 1440),
    width: 1280,
    height: 640,
  },
  "region-therma-mesa": {
    clip: "region-therma-mesa",
    webm: "/art/brand/region-therma-mesa.webm",
    mp4: "/art/brand/region-therma-mesa.mp4",
    poster: brandArtUrl("brand/therma-mesa", 1440),
    width: 1280,
    height: 640,
  },
  "region-zeolite-plateau": {
    clip: "region-zeolite-plateau",
    webm: "/art/brand/region-zeolite-plateau.webm",
    mp4: "/art/brand/region-zeolite-plateau.mp4",
    poster: brandArtUrl("brand/zeolite-plateau", 1440),
    width: 1280,
    height: 640,
  },
  "region-graviton-upland": {
    clip: "region-graviton-upland",
    webm: "/art/brand/region-graviton-upland.webm",
    mp4: "/art/brand/region-graviton-upland.mp4",
    poster: brandArtUrl("brand/graviton-upland", 1440),
    width: 1280,
    height: 640,
  },
  "region-neuron-basin": {
    clip: "region-neuron-basin",
    webm: "/art/brand/region-neuron-basin.webm",
    mp4: "/art/brand/region-neuron-basin.mp4",
    poster: brandArtUrl("brand/neuron-basin", 1440),
    width: 1280,
    height: 640,
  },
  "crest-graviton-upland": {
    clip: "crest-graviton-upland",
    webm: "/art/brand/crest-graviton-upland.webm",
    mp4: "/art/brand/crest-graviton-upland.mp4",
    poster: "/art/brand/crest-graviton-upland-poster.jpg",
    width: 768,
    height: 768,
  },
  "crest-plasma-prairie": {
    clip: "crest-plasma-prairie",
    webm: "/art/brand/crest-plasma-prairie.webm",
    mp4: "/art/brand/crest-plasma-prairie.mp4",
    poster: "/art/brand/crest-plasma-prairie-poster.jpg",
    width: 768,
    height: 768,
  },
  "crest-neuron-basin": {
    clip: "crest-neuron-basin",
    webm: "/art/brand/crest-neuron-basin.webm",
    mp4: "/art/brand/crest-neuron-basin.mp4",
    poster: "/art/brand/crest-neuron-basin-poster.jpg",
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
  "crest-fluxon-ridge": {
    clip: "crest-fluxon-ridge",
    webm: "/art/brand/crest-fluxon-ridge.webm",
    mp4: "/art/brand/crest-fluxon-ridge.mp4",
    poster: "/art/brand/crest-fluxon-ridge-poster.jpg",
    width: 768,
    height: 768,
  },
  "crest-therma-mesa": {
    clip: "crest-therma-mesa",
    webm: "/art/brand/crest-therma-mesa.webm",
    mp4: "/art/brand/crest-therma-mesa.mp4",
    poster: "/art/brand/crest-therma-mesa-poster.jpg",
    width: 768,
    height: 768,
  },
  "crest-zeolite-plateau": {
    clip: "crest-zeolite-plateau",
    webm: "/art/brand/crest-zeolite-plateau.webm",
    mp4: "/art/brand/crest-zeolite-plateau.mp4",
    poster: "/art/brand/crest-zeolite-plateau-poster.jpg",
    width: 768,
    height: 768,
  },
} as const satisfies Record<string, AmbientClipMeta>;

export type AmbientClipId = keyof typeof AMBIENT_CLIPS;
