// GET /data/angel-investors.json: publicly self-disclosed individual Colorado
// angel investors writing personal checks, sorted by id with edition groups and region.
import { getCollection } from "astro:content";

import { jsonFile, openAngelInvestors } from "../../lib/data/open-data";

export async function GET() {
  const angels = (await getCollection("angelInvestors")).map((e) => e.data);
  const editions = (await getCollection("angelInvestorEditions")).map((e) => e.data);
  return jsonFile(openAngelInvestors(angels, editions));
}
