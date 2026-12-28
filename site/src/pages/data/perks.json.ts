// GET /data/perks.json: the startup credit and perk programs Colorado
// Startups verified from first-party pages, sorted by id in the source file.
import { OpenPerkSchema } from "@cs/shared";
import * as z from "zod";

import perks from "../../../../data/perks/open-perks.json";
import { jsonFile } from "../../lib/data/open-data";
import { perkCatalogUrl } from "../../lib/perks/perk-views";

export function GET() {
  const rows = z.array(OpenPerkSchema).parse(perks).map((p) => ({ ...p, url: perkCatalogUrl(p) }));
  return jsonFile(rows);
}
