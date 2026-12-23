// GET /api/auth/me: returns the authenticated member's safe profile summary
// (never password_hash or token hashes), or 401 when unauthenticated.

import { readSessionMember, toSafeMember } from "../../lib/auth";
import { json } from "../../lib/forms";

export async function handle(request: Request, env: Env): Promise<Response> {
  const member = await readSessionMember(env.DB, request);
  if (!member) {
    return json({ error: "unauthorized" }, 401);
  }
  return json({ member: toSafeMember(member) }, 200);
}
