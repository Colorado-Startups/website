// Emits static /data/<file>.json endpoints during `astro build` from scripts/sources/pull.mjs output.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const FILES = ["companies", "investors", "angel-investors", "sponsor-leaderboard", "mentor-leaderboard", "resources", "events", "regions"] as const;

export function getStaticPaths() {
  return FILES.map((file) => ({ params: { file } }));
}

export function GET({ params }: { params: { file: string } }) {
  const filePath = join(process.cwd(), ".data", `${params.file}.json`);
  const raw = existsSync(filePath) ? readFileSync(filePath, "utf8") : "[]\n";
  return new Response(raw, {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
