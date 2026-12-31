// GET /api/auth/me: returns the authenticated member's safe profile summary
// (never password_hash or token hashes), linked OAuth provider IDs, and
// configured provider availability flags, or 401 when unauthenticated.

import { readSessionMember, toSafeMember } from "../../lib/auth";
import { json } from "../../lib/forms";
import { listConfiguredProviders } from "../../lib/oauth";

export async function handle(request: Request, env: Env): Promise<Response> {
  const member = await readSessionMember(env.DB, request);
  if (!member) {
    return json({ error: "unauthorized" }, 401);
  }
  let linkedProviders: string[] = [];
  try {
    const rows = await env.DB.prepare(
      "SELECT DISTINCT provider FROM member_oauth_identities WHERE member_id = ?",
    )
      .bind(member.id)
      .all<{ provider: string }>();
    linkedProviders = (rows.results ?? [])
      .map((row) => row.provider)
      .filter((provider): provider is string => typeof provider === "string" && provider.length > 0);
  } catch (err) {
    console.error("failed to load linked oauth providers:", err);
    linkedProviders = [];
  }
  return json(
    {
      member: toSafeMember(member),
      linked_providers: linkedProviders,
      configured_providers: listConfiguredProviders(env),
    },
    200,
  );
}
