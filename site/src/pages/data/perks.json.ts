// GET /data/perks.json: the startup credit and perk programs Colorado
// Startups verified from first-party pages, sorted by id in the source file.
import { OpenPerkSchema } from "@cs/shared";
import * as z from "zod";

import perks from "../../../../data/perks/open-perks.json";
import { jsonFile } from "../../lib/data/open-data";

export function GET() {
  return jsonFile(z.array(OpenPerkSchema).parse(perks));
}
