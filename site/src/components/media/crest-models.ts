// Registry of Meshy 3D crest statues pulled from Colorado-Startups/brand
// dist/3d/ (pinned in brand.lock.json). All 7 regions and the master crest
// ship 3D statues.
import { REGION_CREST_ALT, type RegionArtId } from "../art/keepers";

export type Crest3DId = "colorado-startups" | RegionArtId;

export interface CrestModelMeta {
  id: Crest3DId;
  name: string;
  glb?: string;
  poster: string;
  posterWidth: number;
  posterHeight: number;
  alt: string;
  badge: string;
}

const MASTER_CREST_ALT =
  "Colorado Startups master crest: a golden peak, pine, and forged shield in sculpted relief.";

export const CREST_3D_MODELS: Readonly<Record<Crest3DId, CrestModelMeta>> = {
  "colorado-startups": {
    id: "colorado-startups",
    name: "Colorado Startups",
    glb: "/art/brand/3d/colorado-startups.glb",
    poster: "/art/brand/3d/colorado-startups-poster.jpg",
    posterWidth: 512,
    posterHeight: 512,
    alt: MASTER_CREST_ALT,
    badge: "3D crest statue",
  },
  "photon-mountain": {
    id: "photon-mountain",
    name: "Photon Mountain",
    glb: "/art/brand/3d/photon-mountain.glb",
    poster: "/art/brand/3d/photon-mountain-poster.jpg",
    posterWidth: 512,
    posterHeight: 512,
    alt: REGION_CREST_ALT["photon-mountain"],
    badge: "3D crest statue",
  },
  "fluxon-ridge": {
    id: "fluxon-ridge",
    name: "Fluxon Ridge",
    glb: "/art/brand/3d/fluxon-ridge.glb",
    poster: "/art/brand/3d/fluxon-ridge-poster.jpg",
    posterWidth: 512,
    posterHeight: 512,
    alt: REGION_CREST_ALT["fluxon-ridge"],
    badge: "3D crest statue",
  },
  "plasma-prairie": {
    id: "plasma-prairie",
    name: "Plasma Prairie",
    glb: "/art/brand/3d/plasma-prairie.glb",
    poster: "/art/brand/3d/plasma-prairie-poster.jpg",
    posterWidth: 512,
    posterHeight: 512,
    alt: REGION_CREST_ALT["plasma-prairie"],
    badge: "3D crest statue",
  },
  "neuron-basin": {
    id: "neuron-basin",
    name: "Neuron Basin",
    glb: "/art/brand/3d/neuron-basin.glb",
    poster: "/art/brand/3d/neuron-basin-poster.jpg",
    posterWidth: 512,
    posterHeight: 512,
    alt: REGION_CREST_ALT["neuron-basin"],
    badge: "3D crest statue",
  },
  "graviton-upland": {
    id: "graviton-upland",
    name: "Graviton Upland",
    glb: "/art/brand/3d/graviton-upland.glb",
    poster: "/art/brand/3d/graviton-upland-poster.jpg",
    posterWidth: 512,
    posterHeight: 512,
    alt: REGION_CREST_ALT["graviton-upland"],
    badge: "3D crest statue",
  },
  "therma-mesa": {
    id: "therma-mesa",
    name: "Therma Mesa",
    glb: "/art/brand/3d/therma-mesa.glb",
    poster: "/art/brand/3d/therma-mesa-poster.jpg",
    posterWidth: 512,
    posterHeight: 512,
    alt: REGION_CREST_ALT["therma-mesa"],
    badge: "3D crest statue",
  },
  "zeolite-plateau": {
    id: "zeolite-plateau",
    name: "Zeolite Plateau",
    glb: "/art/brand/3d/zeolite-plateau.glb",
    poster: "/art/brand/3d/zeolite-plateau-poster.jpg",
    posterWidth: 512,
    posterHeight: 512,
    alt: REGION_CREST_ALT["zeolite-plateau"],
    badge: "3D crest statue",
  },
};
