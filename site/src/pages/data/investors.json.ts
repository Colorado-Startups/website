// GET /data/investors.json: the verified investor directory, one record per
// firm, sorted by id, each with its edition groups and region. The keeper MCP
// servers read it through the ASSETS binding (worker/mcp/data.ts).
import { getCollection } from "astro:content";

import { jsonFile, openInvestors } from "../../lib/data/open-data";

export async function GET() {
  const investors = (await getCollection("investors")).map((e) => e.data);
  const editions = (await getCollection("investorEditions")).map((e) => e.data);
  return jsonFile(openInvestors(investors, editions));
}
