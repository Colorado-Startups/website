// GET /api/auth/me: returns the authenticated member's safe profile summary
// (never password_hash or token hashes), linked OAuth provider IDs,
// configured provider availability flags, and Microsoft account type
// ("work" | "personal" | null), or 401 when unauthenticated.

import { readSessionMember, toSafeMember } from "../../lib/auth";
import { errText } from "../../lib/errors";
import { json } from "../../lib/forms";
import {
  classifyMicrosoftAccountType,
  listConfiguredProviders,
  type MicrosoftAccountType,
} from "../../lib/oauth";

interface LinkedIdentityRow {
  provider: string;
  provider_subject: string | null;
  provider_username: string | null;
  provider_email: string | null;
}

export async function handle(request: Request, env: Env): Promise<Response> {
  const member = await readSessionMember(env.DB, request);
  if (!member) {
    return json({ error: "unauthorized" }, 401);
  }
  let linkedProviders: string[] = [];
  let microsoftAccountType: MicrosoftAccountType = null;
  try {
    const rows = await env.DB.prepare(
      "SELECT provider, provider_subject, provider_username, provider_email FROM member_oauth_identities WHERE member_id = ? ORDER BY last_used_at DESC, updated_at DESC",
    )
      .bind(member.id)
      .all<LinkedIdentityRow>();
    const seen = new Set<string>();
    let seenMicrosoft = false;
    for (const row of rows.results ?? []) {
      if (typeof row.provider === "string" && row.provider.length > 0 && !seen.has(row.provider)) {
        seen.add(row.provider);
        linkedProviders.push(row.provider);
      }
      if (row.provider === "microsoft" && !seenMicrosoft) {
        seenMicrosoft = true;
        microsoftAccountType = classifyMicrosoftAccountType(row);
      }
    }
  } catch (err) {
    console.error("failed to load linked oauth providers:", errText(err));
    linkedProviders = [];
    microsoftAccountType = null;
  }
  return json(
    {
      member: toSafeMember(member),
      linked_providers: linkedProviders,
      configured_providers: listConfiguredProviders(env),
      microsoft_account_type: microsoftAccountType,
    },
    200,
  );
}
