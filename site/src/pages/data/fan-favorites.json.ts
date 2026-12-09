// GET /data/fan-favorites.json: verified fan favorite aggregates. The file is
// an empty array while ratings are collecting and before any target qualifies.
import { OpenFanFavoriteSchema } from "@cs/shared";
import * as z from "zod";

import favorites from "../../../../data/fan-favorites/2026.json";
import { jsonFile } from "../../lib/data/open-data";

export function GET() {
  return jsonFile(z.array(OpenFanFavoriteSchema).parse(favorites));
}
