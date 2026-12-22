// Registry of Meshy 3D crest statues pulled from Colorado-Startups/brand
// dist/3d/ (pinned in brand.lock.json). Helios Mesa falls back cleanly to its
// 2D crest until Brand ships dist/3d/helios-mesa.glb.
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
  "space-peak": {
    id: "space-peak",
    name: "Space Peak",
    glb: "/art/brand/3d/space-peak.glb",
    poster: "/art/brand/3d/space-peak-poster.jpg",
    posterWidth: 512,
    posterHeight: 512,
    alt: REGION_CREST_ALT["space-peak"],
    badge: "3D crest statue",
  },
  "fusion-canyon": {
    id: "fusion-canyon",
    name: "Fusion Canyon",
    glb: "/art/brand/3d/fusion-canyon.glb",
    poster: "/art/brand/3d/fusion-canyon-poster.jpg",
    posterWidth: 512,
    posterHeight: 512,
    alt: REGION_CREST_ALT["fusion-canyon"],
    badge: "3D crest statue",
  },
  "genome-basin": {
    id: "genome-basin",
    name: "Genome Basin",
    glb: "/art/brand/3d/genome-basin.glb",
    poster: "/art/brand/3d/genome-basin-poster.jpg",
    posterWidth: 512,
    posterHeight: 512,
    alt: REGION_CREST_ALT["genome-basin"],
    badge: "3D crest statue",
  },
  "aero-plateau": {
    id: "aero-plateau",
    name: "Aero Plateau",
    glb: "/art/brand/3d/aero-plateau.glb",
    poster: "/art/brand/3d/aero-plateau-poster.jpg",
    posterWidth: 512,
    posterHeight: 512,
    alt: REGION_CREST_ALT["aero-plateau"],
    badge: "3D crest statue",
  },
  "therma-caldera": {
    id: "therma-caldera",
    name: "Therma Caldera",
    glb: "/art/brand/3d/therma-caldera.glb",
    poster: "/art/brand/3d/therma-caldera-poster.jpg",
    posterWidth: 512,
    posterHeight: 512,
    alt: REGION_CREST_ALT["therma-caldera"],
    badge: "3D crest statue",
  },
  "helios-mesa": {
    id: "helios-mesa",
    name: "Helios Mesa",
    poster: "/art/brand/helios-mesa-512-512.webp",
    posterWidth: 512,
    posterHeight: 512,
    alt: REGION_CREST_ALT["helios-mesa"],
    badge: "2D crest · 3D statue coming soon",
  },
};
