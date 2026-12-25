// Build-time image lookups for the Team page.
//
// Keeper portraits are not here: KeeperCard uses L7's Portrait, which serves
// the pulled brand file brand/<id> through brandArt in
// src/components/art/art-assets.ts.
//
// People photos: a person's `photo` field is a file name in ./photos/ without
// the extension, e.g. "paul-foley". The four photos there come from CS's own
// public Team page (coloradostartups.org/the-team), saved by L6's Squarespace
// backup script and resized to 640 px.
import type { ImageMetadata } from "astro";

const PHOTOS = import.meta.glob<{ default: ImageMetadata }>("./photos/*.{webp,png,jpg}", { eager: true });
const PORTRAIT_VIDEOS = import.meta.glob<{ default: string }>("./photos/*.{webm,mp4}", { eager: true });

export interface PortraitVideoSources {
  webm?: string;
  mp4?: string;
}

const stemOf = (file: string) => file.slice(file.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "");

/** Each photo by its file name without the extension, e.g. "paul-foley". */
const photos = new Map(Object.entries(PHOTOS).map(([file, mod]) => [stemOf(file), mod.default]));

/** Optional looping portrait clips keyed by base filename without extension. */
const portraitVideos = new Map<string, PortraitVideoSources>();
for (const [file, mod] of Object.entries(PORTRAIT_VIDEOS)) {
  const stem = stemOf(file);
  const existing = portraitVideos.get(stem) ?? {};
  if (file.endsWith(".webm")) existing.webm = mod.default;
  else if (file.endsWith(".mp4")) existing.mp4 = mod.default;
  portraitVideos.set(stem, existing);
}

export function personPhoto(photo: string | undefined): ImageMetadata | undefined {
  return photo ? photos.get(photo) : undefined;
}

export function personPortraitVideo(photo: string | undefined): PortraitVideoSources | undefined {
  return photo ? portraitVideos.get(photo) : undefined;
}
