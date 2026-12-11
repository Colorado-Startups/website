// GET /data/fan-favorites.json: verified fan favorite aggregates, filtered
// through the active visibility policy so caution-tier scores are not leaked.
import { OpenFanFavoriteSchema } from "@cs/shared";
import * as z from "zod";

import favorites from "../../../../data/fan-favorites/2026.json";
import { filterPublicFanFavorites } from "../../../worker/lib/investor-ratings";
import { jsonFile } from "../../lib/data/open-data";

export function GET() {
  const parsed = z.array(OpenFanFavoriteSchema).parse(favorites);
  return jsonFile(filterPublicFanFavorites(parsed));
}
