// Emits static /data/<file>.json endpoints during `astro build` from scripts/sources/pull.mjs output.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const FILES = ["companies", "investors", "sponsor-leaderboard", "mentor-leaderboard", "resources", "events", "regions"] as const;

export function getStaticPaths() {
  return FILES.map((file) => ({ params: { file } }));
}

export function GET({ params }: { params: { file: string } }) {
  const raw = readFileSync(join(process.cwd(), ".data", `${params.file}.json`), "utf8");
  return new Response(raw, {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
