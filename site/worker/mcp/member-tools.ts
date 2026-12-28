// Authenticated Bearer member tools for /mcp (Board #13 W-MCP-1).
// Registered ONLY when a validated Bearer token is present on the request.
// Kept in its own module so worker/mcp/server.ts preserves the exact count of
// 11 keyless public tools checked by site/test/dom/connect.test.ts.
import { listMemberAiGrants } from "@colorado-startups/post-quantum-encrypted-logins/ai-connectors";
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";

import { QUEST_CATALOG, VALID_QUEST_IDS } from "../../src/lib/community/quests-catalog";
import { completeMemberQuest, listMemberQuests } from "../routes/quests";

export interface McpAuthContext {
  memberId: string;
  grantId: string;
  clientId: string | null;
  aiClientId: string | null;
  scopes: readonly string[];
  db: D1Database;
}

/** Write-scoped MCP tools mapped to the required OAuth scope. */
export const WRITE_MCP_TOOLS: Readonly<Record<string, string>> = {
  complete_quest: "mcp:write",
};

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const IDEMPOTENT_WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const QUEST_META_BY_ID = new Map(QUEST_CATALOG.map((q) => [q.id, q]));

interface SafeMemberSummaryRow {
  id: string;
  email: string;
  display_name: string | null;
  company: string | null;
  role: string | null;
  region: string | null;
  bio: string | null;
  website_url: string | null;
  linkedin_url: string | null;
  email_verified_at: string | null;
  created_at: string;
  last_login_at: string | null;
}

function result(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }] };
}

function errorResult(data: unknown) {
  return { ...result(data), isError: true };
}

export function registerMemberTools(server: McpServer, auth: McpAuthContext, origin: string): void {
  const abs = (path: string) => new URL(path, origin).toString();
  const canRead = auth.scopes.includes("mcp:read");
  const canWrite = auth.scopes.includes("mcp:write");
  const canReadProfile = auth.scopes.includes("profile:read");

  if (canRead) {
    server.registerTool(
      "my_quests",
      {
        title: "My Colorado Startups quests",
        description:
          "Returns the authenticated member's community quest progress, completion timestamps, and links. Automatically backfills connect_mcp from active AI app grants.",
        inputSchema: z.object({
          status: z.enum(["all", "completed", "pending"]).optional().describe("Filter by all, completed, or pending quests"),
        }),
        annotations: READ_ONLY,
      },
      async ({ status }) => {
        const filter = status ?? "all";
        const data = await listMemberQuests(auth.db, auth.memberId);
        const enriched = data.quests
          .filter((row) => filter === "all" || (filter === "completed" ? row.completed : !row.completed))
          .map((row) => {
            const meta = QUEST_META_BY_ID.get(row.quest_id);
            const url = meta?.href ? (meta.href.startsWith("/") ? abs(meta.href) : meta.href) : undefined;
            return {
              ...row,
              ...(meta
                ? {
                    title: meta.title,
                    keeper: meta.keeper,
                    category: meta.category,
                    group: meta.group,
                    optional: meta.optional,
                  }
                : {}),
              ...(url ? { url } : {}),
            };
          });

        return result({
          member_id: auth.memberId,
          filter,
          completed_count: data.completed_count,
          total_count: data.total_count,
          quests: enriched,
          account_url: abs("/account/#quests"),
        });
      },
    );

    server.registerTool(
      "my_account_summary",
      {
        title: "My Colorado Startups account summary",
        description:
          "Returns a safe summary of the authenticated member's profile, quest progress, verified claims count, and connected AI apps. Includes email only when profile:read scope is granted.",
        inputSchema: z.object({}),
        annotations: READ_ONLY,
      },
      async () => {
        const [memberRow, questData, grants, claimsRow] = await Promise.all([
          auth.db
            .prepare(
              `SELECT id, email, display_name, company, role, region, bio, website_url, linkedin_url,
                      email_verified_at, created_at, last_login_at
               FROM community_members
               WHERE id = ?`,
            )
            .bind(auth.memberId)
            .first<SafeMemberSummaryRow>(),
          listMemberQuests(auth.db, auth.memberId),
          listMemberAiGrants(auth.db, auth.memberId),
          auth.db
            .prepare("SELECT COUNT(*) AS cnt FROM profile_claims WHERE member_id = ? AND status = 'verified'")
            .bind(auth.memberId)
            .first<{ cnt: number }>(),
        ]);

        if (!memberRow) {
          return errorResult({ error: "account_not_found" });
        }

        return result({
          id: memberRow.id,
          ...(canReadProfile ? { email: memberRow.email } : {}),
          display_name: memberRow.display_name,
          company: memberRow.company,
          role: memberRow.role,
          region: memberRow.region,
          email_verified: memberRow.email_verified_at !== null,
          created_at: memberRow.created_at,
          quests: {
            completed_count: questData.completed_count,
            total_count: questData.total_count,
          },
          connected_ai_apps: {
            count: grants.length,
            apps: grants.map((g) => ({
              id: g.id,
              ai_client_id: g.ai_client_id,
              label: g.label,
              link_method: g.link_method,
              scopes: g.scopes,
              created_at: g.created_at,
              last_used_at: g.last_used_at,
            })),
          },
          verified_claims_count: claimsRow?.cnt ?? 0,
          current_grant: {
            grant_id: auth.grantId,
            ai_client_id: auth.aiClientId,
            scopes: auth.scopes,
          },
          account_url: abs("/account/"),
          ai_apps_url: abs("/account/#ai-apps"),
        });
      },
    );
  }

  if (canWrite) {
    server.registerTool(
      "complete_quest",
      {
        title: "Complete a Colorado Startups quest",
        description:
          "Idempotently marks a valid Colorado Startups quest as completed for the authenticated member (requires mcp:write scope).",
        inputSchema: z.object({
          quest_id: z.string().trim().min(1).max(64).describe("Valid quest ID from my_quests or data/quests.json"),
        }),
        annotations: IDEMPOTENT_WRITE,
      },
      async ({ quest_id }) => {
        if (!auth.scopes.includes("mcp:write")) {
          return errorResult({ error: "insufficient_scope", required_scope: "mcp:write" });
        }
        const outcome = await completeMemberQuest(auth.db, auth.memberId, quest_id);
        if (!outcome.ok) {
          return errorResult({ error: outcome.error, valid_quest_ids: VALID_QUEST_IDS });
        }
        return result(outcome);
      },
    );
  }
}
