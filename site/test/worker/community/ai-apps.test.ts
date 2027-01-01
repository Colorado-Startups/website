import { createExecutionContext, SELF, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

import { AI_DESKTOP_CLIENT_IDS } from "../../../src/lib/auth/oauth-catalog";

import { SESSION_COOKIE_NAME } from "../../../worker/lib/auth";
import { handle as handleDeleteAccount } from "../../../worker/routes/account/delete";
import { handle as handleExport } from "../../../worker/routes/account/export";
import {
  AI_GRANT_RETENTION_DAYS,
  handleCatalog,
  handleCreatePairing,
  handleListGrants,
  handleRedeemPairing,
  handleRefreshToken,
  handleRevokeGrant,
  handleRevokeToken,
  purgeExpiredAiPairingData,
} from "../../../worker/routes/auth/ai-apps";
import { handle as handleSignup } from "../../../worker/routes/auth/signup";
import { handleList as handleQuestList } from "../../../worker/routes/quests";
import { resendHandlers } from "../l6/resend-handlers";
import { burstOver } from "../rate-limit";
import { server } from "../server";

const ORIGIN = "https://coloradostartups.org";
const AUTH_LIMIT = 10;

let ipSeq = 1;
const nextIp = () => `203.0.113.${(ipSeq++ % 240) + 1}`;

function makeReq(
  path: string,
  method: string,
  opts: {
    body?: unknown;
    form?: Record<string, string>;
    origin?: string | null;
    secFetchSite?: string | null;
    cookie?: string;
    ip?: string;
  } = {},
): Request {
  const headers = new Headers();
  headers.set("CF-Connecting-IP", opts.ip ?? nextIp());
  if (opts.origin !== null) headers.set("Origin", opts.origin ?? ORIGIN);
  if (opts.secFetchSite !== undefined && opts.secFetchSite !== null) {
    headers.set("Sec-Fetch-Site", opts.secFetchSite);
  }
  if (opts.cookie) headers.set("Cookie", opts.cookie);
  let body: string | undefined;
  if (opts.form) {
    headers.set("Content-Type", "application/x-www-form-urlencoded");
    body = new URLSearchParams(opts.form).toString();
  } else if (opts.body !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(opts.body);
  }
  return new Request(`${ORIGIN}${path}`, { method, headers, body });
}

function getSetCookies(res: Response): string[] {
  const h = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof h.getSetCookie === "function") return h.getSetCookie();
  const single = res.headers.get("Set-Cookie");
  return single ? [single] : [];
}

function extractCookiePair(res: Response, name: string): string | null {
  for (const c of getSetCookies(res)) {
    const first = c.split(";")[0]?.trim() ?? "";
    if (first.startsWith(`${name}=`)) return first;
  }
  return null;
}

async function runWithCtx(fn: (ctx: ExecutionContext) => Promise<Response>): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await fn(ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

async function signupMember(
  email: string,
  opts: { verified?: boolean; password?: string } = {},
): Promise<{ id: string; cookie: string; password: string }> {
  const password = opts.password ?? "correct-horse-battery-staple";
  const resend = resendHandlers();
  server.use(...resend.handlers);
  const res = await runWithCtx((ctx) =>
    handleSignup(
      makeReq("/api/auth/signup", "POST", {
        body: {
          email,
          password,
          display_name: "AI Builder",
          consent_code_of_conduct: true,
          consent_terms: true,
          consent_privacy: true,
        },
      }),
      env,
      ctx,
    ),
  );
  expect(res.status).toBe(201);
  const cookie = extractCookiePair(res, SESSION_COOKIE_NAME);
  expect(cookie).toBeTruthy();

  const row = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  expect(row?.id).toBeTruthy();

  if (opts.verified !== false) {
    await env.DB.prepare("UPDATE community_members SET email_verified_at = ? WHERE id = ?")
      .bind(new Date().toISOString(), row!.id)
      .run();
  }
  return { id: row!.id, cookie: cookie!, password };
}

beforeEach(async () => {
  for (const table of [
    "ai_client_grants",
    "ai_pairing_codes",
    "ai_oauth_auth_codes",
    "ai_oauth_clients",
    "member_sessions",
    "member_auth_tokens",
    "member_sources",
    "member_preferences",
    "member_quests",
    "community_members",
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
});

describe("ai-apps pairing Worker API (WEB-2A)", () => {
  it("serves all 37 canonical Q4 2026 AI apps in Light Side first order", async () => {
    const res = await handleCatalog();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("public");
    const data = (await res.json()) as {
      apps: Array<{
        id: string;
        oss: boolean;
        localOpenWeight: boolean;
        recommendedOAuthProvider: string | null;
        fallbackOAuthProviders: string[];
      }>;
    };
    expect(data.apps).toHaveLength(37);
    expect(data.apps.map((a) => a.id)).toEqual([...AI_DESKTOP_CLIENT_IDS]);
    expect(data.apps.slice(0, 21).every((a) => a.localOpenWeight)).toBe(true);
    expect(data.apps.slice(21).every((a) => !a.localOpenWeight)).toBe(true);
    expect(data.apps.some((a) => a.id === "boodlebox")).toBe(false);
    const grok = data.apps.find((a) => a.id === "grok");
    const grokChat = data.apps.find((a) => a.id === "grok-chat");
    expect(grok?.name).toBe("Grok Build");
    expect(grokChat?.name).toBe("Grok");
    expect(grok?.recommendedOAuthProvider).toBeNull();
    expect(grokChat?.recommendedOAuthProvider).toBeNull();
    expect(data.apps.every((a) => a.recommendedOAuthProvider !== "x")).toBe(true);
    expect(data.apps.every((a) => !a.fallbackOAuthProviders.includes("x"))).toBe(true);
  });

  it("supports end-to-end pairing create, redeem, list, and non-colliding revoke for site-extended and split IDs", async () => {
    const member = await signupMember("extended-pairing@example.org", { verified: true });
    for (const id of ["deepseek-harness", "codex", "grok", "grok-chat", "perplexity"]) {
      const createRes = await handleCreatePairing(
        makeReq("/api/auth/ai-apps/pairing/create", "POST", {
          cookie: member.cookie,
          body: { ai_client_id: id },
        }),
        env,
      );
      expect(createRes.status, id).toBe(201);
      const created = (await createRes.json()) as { pairing_code: string; ai_client_id: string };
      expect(created.ai_client_id, id).toBe(id);

      const redeemRes = await handleRedeemPairing(
        makeReq("/api/auth/ai-apps/pairing/redeem", "POST", {
          origin: null,
          body: { pairing_code: created.pairing_code, ai_client_id: id },
        }),
        env,
      );
      expect(redeemRes.status, id).toBe(200);
      const redeemed = (await redeemRes.json()) as { ai_client_id: string };
      expect(redeemed.ai_client_id, id).toBe(id);
    }

    const listBefore = (await (
      await handleListGrants(makeReq("/api/auth/ai-apps/grants", "GET", { cookie: member.cookie }), env)
    ).json()) as { grants: Array<{ ai_client_id: string }> };
    expect(listBefore.grants.map((g) => g.ai_client_id).sort()).toEqual([
      "codex",
      "deepseek-harness",
      "grok",
      "grok-chat",
      "perplexity",
    ]);

    // Revoking grok-chat (consumer Grok) must NOT revoke pre-existing grok (Grok Build).
    const revGrokChat = await handleRevokeGrant(
      makeReq("/api/auth/ai-apps/grants/revoke", "POST", {
        cookie: member.cookie,
        body: { ai_client_id: "grok-chat" },
      }),
      env,
    );
    expect(revGrokChat.status).toBe(200);
    expect(await revGrokChat.json()).toEqual({ ok: true, revoked: 1 });

    const listAfter = (await (
      await handleListGrants(makeReq("/api/auth/ai-apps/grants", "GET", { cookie: member.cookie }), env)
    ).json()) as { grants: Array<{ ai_client_id: string }> };
    expect(listAfter.grants.map((g) => g.ai_client_id)).toContain("grok");
    expect(listAfter.grants.map((g) => g.ai_client_id)).not.toContain("grok-chat");

    // Re-pair grok-chat and confirm revoking grok (Grok Build) does NOT revoke grok-chat.
    const grokChatCreate = await handleCreatePairing(
      makeReq("/api/auth/ai-apps/pairing/create", "POST", {
        cookie: member.cookie,
        body: { ai_client_id: "grok-chat" },
      }),
      env,
    );
    const grokChatCode = ((await grokChatCreate.json()) as { pairing_code: string }).pairing_code;
    await handleRedeemPairing(
      makeReq("/api/auth/ai-apps/pairing/redeem", "POST", {
        origin: null,
        body: { pairing_code: grokChatCode, ai_client_id: "grok-chat" },
      }),
      env,
    );
    const revGrok = await handleRevokeGrant(
      makeReq("/api/auth/ai-apps/grants/revoke", "POST", {
        cookie: member.cookie,
        body: { ai_client_id: "grok" },
      }),
      env,
    );
    expect(revGrok.status).toBe(200);
    expect(await revGrok.json()).toEqual({ ok: true, revoked: 1 });

    const listFinal = (await (
      await handleListGrants(makeReq("/api/auth/ai-apps/grants", "GET", { cookie: member.cookie }), env)
    ).json()) as { grants: Array<{ ai_client_id: string }> };
    expect(listFinal.grants.map((g) => g.ai_client_id)).toContain("grok-chat");
    expect(listFinal.grants.map((g) => g.ai_client_id)).not.toContain("grok");
  });

  it("enforces authentication, email verification, CSRF, and rate limiting", async () => {
    // Unauthenticated requests return 401.
    expect((await handleListGrants(makeReq("/api/auth/ai-apps/grants", "GET"), env)).status).toBe(401);
    expect(
      (
        await handleCreatePairing(
          makeReq("/api/auth/ai-apps/pairing/create", "POST", { body: { ai_client_id: "hermes" } }),
          env,
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await handleRevokeGrant(
          makeReq("/api/auth/ai-apps/grants/revoke", "POST", { body: { revoke_all: true } }),
          env,
        )
      ).status,
    ).toBe(401);

    // Cross-origin CSRF rejected with 403.
    const verified = await signupMember("csrf@example.org", { verified: true });
    expect(
      (
        await handleCreatePairing(
          makeReq("/api/auth/ai-apps/pairing/create", "POST", {
            cookie: verified.cookie,
            origin: "https://evil.example",
            body: { ai_client_id: "hermes" },
          }),
          env,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await handleRevokeGrant(
          makeReq("/api/auth/ai-apps/grants/revoke", "POST", {
            cookie: verified.cookie,
            origin: "https://evil.example",
            body: { revoke_all: true },
          }),
          env,
        )
      ).status,
    ).toBe(403);

    // Unverified email blocked from creating pairing codes.
    const unverified = await signupMember("unverified@example.org", { verified: false });
    const unvRes = await handleCreatePairing(
      makeReq("/api/auth/ai-apps/pairing/create", "POST", {
        cookie: unverified.cookie,
        body: { ai_client_id: "hermes" },
      }),
      env,
    );
    expect(unvRes.status).toBe(403);
    expect(await unvRes.json()).toEqual({ error: "email_unverified" });

    // Per-IP rate limiting triggers 429 on burst.
    const statuses: number[] = [];
    for (let i = 0; i < burstOver(AUTH_LIMIT); i++) {
      const r = await handleRedeemPairing(
        makeReq("/api/auth/ai-apps/pairing/redeem", "POST", {
          ip: "203.0.113.250",
          origin: null,
          body: { pairing_code: `2345-6789-AA${String(i).padStart(2, "0")}` },
        }),
        env,
      );
      statuses.push(r.status);
    }
    expect(statuses).toContain(429);
  });

  it("runs the full pairing lifecycle across canonical IDs and legacy aliases, refresh rotation, and revokes", async () => {
    const member = await signupMember("pair@example.org", { verified: true });

    // 1. Create pairing code for legacy alias "claude-code" -> canonical "claude".
    const createRes = await handleCreatePairing(
      makeReq("/api/auth/ai-apps/pairing/create", "POST", {
        cookie: member.cookie,
        body: { ai_client_id: "claude-code", label: "Work laptop", scopes: ["mcp:read", "mcp:tools"] },
      }),
      env,
    );
    expect(createRes.status).toBe(201);
    expect(createRes.headers.get("Cache-Control")).toContain("no-store");
    const created = (await createRes.json()) as {
      ok: boolean;
      pairing_code: string;
      ai_client_id: string;
      scopes: string[];
      expires_at: string;
    };
    expect(created.ok).toBe(true);
    expect(created.ai_client_id).toBe("claude");
    expect(created.pairing_code).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);

    // Pairing code is stored hashed only.
    const rawStored = await env.DB.prepare("SELECT code_hash FROM ai_pairing_codes")
      .first<{ code_hash: string }>();
    expect(rawStored?.code_hash).not.toContain(created.pairing_code);

    // 2. Redeem once via form-urlencoded body (no browser Origin/CSRF needed).
    const redeemRes = await handleRedeemPairing(
      makeReq("/api/auth/ai-apps/pairing/redeem", "POST", {
        origin: null,
        form: { pairing_code: created.pairing_code, ai_client_id: "claude" },
      }),
      env,
    );
    expect(redeemRes.status).toBe(200);
    expect(redeemRes.headers.get("Cache-Control")).toContain("no-store");
    const tokens = (await redeemRes.json()) as {
      access_token: string;
      refresh_token: string;
      token_type: string;
      grant_id: string;
      ai_client_id: string;
    };
    expect(tokens.token_type).toBe("Bearer");
    expect(tokens.ai_client_id).toBe("claude");
    expect(tokens.access_token).toMatch(/^pqat_/);
    expect(tokens.refresh_token).toMatch(/^pqrt_/);

    // 3. Replaying the consumed pairing code fails.
    const replayRes = await handleRedeemPairing(
      makeReq("/api/auth/ai-apps/pairing/redeem", "POST", {
        origin: null,
        body: { pairing_code: created.pairing_code },
      }),
      env,
    );
    expect(replayRes.status).toBe(400);
    expect(await replayRes.json()).toEqual({ error: "invalid_pairing_code" });

    // 4. List grants exposes safe metadata only (no token hashes).
    const listRes = await handleListGrants(
      makeReq("/api/auth/ai-apps/grants", "GET", { cookie: member.cookie }),
      env,
    );
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()) as { grants: Array<Record<string, unknown>> };
    expect(listed.grants).toHaveLength(1);
    expect(listed.grants[0]?.ai_client_id).toBe("claude");
    expect(listed.grants[0]?.label).toBe("Work laptop");
    expect(listed.grants[0]).not.toHaveProperty("access_token_hash");
    expect(listed.grants[0]).not.toHaveProperty("refresh_token_hash");

    // 5. Refresh rotates tokens and invalidates the previous refresh token.
    const refreshRes = await handleRefreshToken(
      makeReq("/api/auth/ai-apps/token/refresh", "POST", {
        origin: null,
        body: { refresh_token: tokens.refresh_token },
      }),
      env,
    );
    expect(refreshRes.status).toBe(200);
    const rotated = (await refreshRes.json()) as { access_token: string; refresh_token: string };
    expect(rotated.access_token).not.toBe(tokens.access_token);
    expect(rotated.refresh_token).not.toBe(tokens.refresh_token);

    const oldRefreshRes = await handleRefreshToken(
      makeReq("/api/auth/ai-apps/token/refresh", "POST", {
        origin: null,
        body: { refresh_token: tokens.refresh_token },
      }),
      env,
    );
    expect(oldRefreshRes.status).toBe(400);

    // 6. Pair additional apps (hermes, openclaw, jan, grok-build) and test export/revoke modes.
    for (const alias of ["hermes", "openclaw", "jan", "grok-build"]) {
      const c = await handleCreatePairing(
        makeReq("/api/auth/ai-apps/pairing/create", "POST", {
          cookie: member.cookie,
          body: { ai_client_id: alias },
        }),
        env,
      );
      expect(c.status).toBe(201);
      const cj = (await c.json()) as { pairing_code: string };
      const r = await handleRedeemPairing(
        makeReq("/api/auth/ai-apps/pairing/redeem", "POST", {
          origin: null,
          body: { pairing_code: cj.pairing_code },
        }),
        env,
      );
      expect(r.status).toBe(200);
    }

    // Export exposes safe ai_app_connections without token hashes.
    const expRes = await handleExport(
      makeReq("/api/account/export", "GET", { cookie: member.cookie }),
      env,
    );
    expect(expRes.status).toBe(200);
    const expJson = (await expRes.json()) as { ai_app_connections: Array<Record<string, unknown>> };
    expect(expJson.ai_app_connections).toHaveLength(5);
    const expText = JSON.stringify(expJson);
    expect(expText).not.toContain("access_token_hash");
    expect(expText).not.toContain("refresh_token_hash");

    // Cross-member isolation: another member cannot list or revoke member's grants.
    const other = await signupMember("other@example.org", { verified: true });
    const otherList = await handleListGrants(
      makeReq("/api/auth/ai-apps/grants", "GET", { cookie: other.cookie }),
      env,
    );
    expect(otherList.status).toBe(200);
    expect(((await otherList.json()) as { grants: unknown[] }).grants).toEqual([]);
    const otherRevoke = await handleRevokeGrant(
      makeReq("/api/auth/ai-apps/grants/revoke", "POST", {
        cookie: other.cookie,
        body: { grant_id: tokens.grant_id },
      }),
      env,
    );
    expect(otherRevoke.status).toBe(200);
    expect(await otherRevoke.json()).toEqual({ ok: true, revoked: 0 });

    // Revoke by grant_id.
    const revId = await handleRevokeGrant(
      makeReq("/api/auth/ai-apps/grants/revoke", "POST", {
        cookie: member.cookie,
        body: { grant_id: tokens.grant_id },
      }),
      env,
    );
    expect(revId.status).toBe(200);
    expect(await revId.json()).toEqual({ ok: true, revoked: 1 });

    // Revoke by ai_client_id (grok-build).
    const revClient = await handleRevokeGrant(
      makeReq("/api/auth/ai-apps/grants/revoke", "POST", {
        cookie: member.cookie,
        body: { ai_client_id: "grok-build" },
      }),
      env,
    );
    expect(revClient.status).toBe(200);
    expect(await revClient.json()).toEqual({ ok: true, revoked: 1 });

    // Revoke all remaining.
    const revAll = await handleRevokeGrant(
      makeReq("/api/auth/ai-apps/grants/revoke", "POST", {
        cookie: member.cookie,
        body: { revoke_all: true },
      }),
      env,
    );
    expect(revAll.status).toBe(200);
    expect(await revAll.json()).toEqual({ ok: true, revoked: 3 });

    // RFC 7009 token revoke always returns 200.
    const rfcRev = await handleRevokeToken(
      makeReq("/api/auth/ai-apps/token/revoke", "POST", {
        origin: null,
        body: { token: rotated.access_token },
      }),
      env,
    );
    expect(rfcRev.status).toBe(200);
    expect(await rfcRev.json()).toEqual({ ok: true });

    // Account deletion cascades cleanly across ai_client_grants and ai_pairing_codes.
    const delRes = await handleDeleteAccount(
      makeReq("/api/account/delete", "POST", {
        cookie: member.cookie,
        body: { confirm: "DELETE", password: member.password },
      }),
      env,
    );
    expect(delRes.status).toBe(200);
    const remainingGrants = await env.DB.prepare("SELECT COUNT(*) AS n FROM ai_client_grants").first<{ n: number }>();
    const remainingCodes = await env.DB.prepare("SELECT COUNT(*) AS n FROM ai_pairing_codes").first<{ n: number }>();
    expect(remainingGrants?.n).toBe(0);
    expect(remainingCodes?.n).toBe(0);
  });

  it("requires OAuth 2.1 Bearer auth on /mcp", async () => {
    const res = await SELF.fetch(`${ORIGIN}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "test-client", version: "1.0.0" },
        },
      }),
    });
    expect(res.status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toContain(
      `resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
    );
  });

  it("purgeExpiredAiPairingData deletes expired rows and preserves active ones", async () => {
    const member = await signupMember("sweep-ai@example.org", { verified: true });
    const now = new Date();
    const oldIso = new Date(now.getTime() - (AI_GRANT_RETENTION_DAYS + 5) * 86_400_000).toISOString();
    const expiredIso = new Date(now.getTime() - 60_000).toISOString();
    const futureIso = new Date(now.getTime() + 3_600_000).toISOString();

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO ai_oauth_clients (client_id, client_name, ai_client_id, redirect_uris, allowed_scopes, created_at, last_used_at)
         VALUES ('pqai_sweep', 'Sweep Client', 'hermes', '["https://example.org/cb"]', '["mcp:read"]', ?, ?)`,
      ).bind(oldIso, oldIso),
      env.DB.prepare(
        `INSERT INTO ai_oauth_auth_codes (code_hash, member_id, client_id, ai_client_id, redirect_uri, code_challenge, code_challenge_method, scopes, expires_at, created_at)
         VALUES ('old-ac', ?, 'pqai_sweep', 'hermes', 'https://example.org/cb', 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'S256', '["mcp:read"]', ?, ?),
                ('live-ac', ?, 'pqai_sweep', 'hermes', 'https://example.org/cb', 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'S256', '["mcp:read"]', ?, ?)`,
      ).bind(member.id, expiredIso, oldIso, member.id, futureIso, now.toISOString()),
      env.DB.prepare(
        `INSERT INTO ai_pairing_codes (code_hash, member_id, ai_client_id, scopes, expires_at, created_at)
         VALUES ('old-code', ?, 'hermes', '["mcp:read"]', ?, ?),
                ('live-code', ?, 'hermes', '["mcp:read"]', ?, ?)`,
      ).bind(member.id, expiredIso, oldIso, member.id, futureIso, now.toISOString()),
      env.DB.prepare(
        `INSERT INTO ai_client_grants
           (id, member_id, ai_client_id, link_method, scopes, access_token_hash, refresh_token_hash, access_expires_at, refresh_expires_at, revoked_at, created_at, updated_at)
         VALUES
           ('old-grant', ?, 'hermes', 'pairing_code', '["mcp:read"]', 'at-old', 'rt-old', ?, ?, ?, ?, ?),
           ('live-grant', ?, 'hermes', 'pairing_code', '["mcp:read"]', 'at-live', 'rt-live', ?, ?, NULL, ?, ?)`,
      ).bind(
        member.id,
        oldIso,
        oldIso,
        oldIso,
        oldIso,
        oldIso,
        member.id,
        futureIso,
        futureIso,
        now.toISOString(),
        now.toISOString(),
      ),
    ]);

    const purged = await purgeExpiredAiPairingData(env.DB, now);
    expect(purged.pairingCodes).toBe(1);
    expect(purged.authCodes).toBe(1);
    expect(purged.grants).toBe(1);

    const liveCodes = await env.DB.prepare("SELECT COUNT(*) AS n FROM ai_pairing_codes").first<{ n: number }>();
    const liveAuthCodes = await env.DB.prepare("SELECT COUNT(*) AS n FROM ai_oauth_auth_codes").first<{ n: number }>();
    const liveGrants = await env.DB.prepare("SELECT COUNT(*) AS n FROM ai_client_grants").first<{ n: number }>();
    expect(liveCodes?.n).toBe(1);
    expect(liveAuthCodes?.n).toBe(1);
    expect(liveGrants?.n).toBe(1);
  });

  it("excludes expired grants from GET /api/auth/ai-apps/grants while keeping refreshable and export rows", async () => {
    const member = await signupMember("expired-grants@example.org", { verified: true });
    const now = Date.now();
    const pastIso = new Date(now - 60_000).toISOString();
    const futureIso = new Date(now + 3_600_000).toISOString();
    const nowIso = new Date(now).toISOString();

    await env.DB.prepare(
      `INSERT INTO ai_client_grants
         (id, member_id, ai_client_id, link_method, scopes, access_token_hash, refresh_token_hash, access_expires_at, refresh_expires_at, revoked_at, created_at, updated_at)
       VALUES
         ('grant-expired-both', ?, 'hermes', 'pairing_code', '["mcp:read"]', 'at-exp-1', 'rt-exp-1', ?, ?, NULL, ?, ?),
         ('grant-expired-no-rt', ?, 'goose', 'pairing_code', '["mcp:read"]', 'at-exp-2', NULL, ?, NULL, NULL, ?, ?),
         ('grant-refresh-live', ?, 'claude', 'pairing_code', '["mcp:read"]', 'at-exp-3', 'rt-exp-3', ?, ?, NULL, ?, ?)`,
    )
      .bind(
        member.id,
        pastIso,
        pastIso,
        nowIso,
        nowIso,
        member.id,
        pastIso,
        nowIso,
        nowIso,
        member.id,
        pastIso,
        futureIso,
        nowIso,
        nowIso,
      )
      .run();

    const listRes = await handleListGrants(
      makeReq("/api/auth/ai-apps/grants", "GET", { cookie: member.cookie }),
      env,
    );
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()) as { grants: Array<{ id: string }> };
    expect(listed.grants.map((g) => g.id)).toEqual(["grant-refresh-live"]);

    const expRes = await handleExport(
      makeReq("/api/account/export", "GET", { cookie: member.cookie }),
      env,
    );
    expect(expRes.status).toBe(200);
    const exp = (await expRes.json()) as { ai_app_connections: Array<{ id: string }> };
    expect(exp.ai_app_connections.map((g) => g.id).sort()).toEqual([
      "grant-expired-both",
      "grant-expired-no-rt",
      "grant-refresh-live",
    ]);
  });

  it("auto-completes connect_mcp on pairing redeem, skips failed redeems, and backfills only from active grants", async () => {
    const member = await signupMember("quest-pair@example.org", { verified: true });

    // Failed redeem does not complete connect_mcp.
    const badRedeem = await handleRedeemPairing(
      makeReq("/api/auth/ai-apps/pairing/redeem", "POST", {
        origin: null,
        body: { pairing_code: "2345-6789-ABCD" },
      }),
      env,
    );
    expect(badRedeem.status).toBe(400);
    const badQuest = await env.DB.prepare(
      "SELECT quest_id FROM member_quests WHERE member_id = ? AND quest_id = 'connect_mcp'",
    )
      .bind(member.id)
      .first();
    expect(badQuest).toBeNull();

    // Successful pairing redeem auto-completes connect_mcp.
    const createRes = await handleCreatePairing(
      makeReq("/api/auth/ai-apps/pairing/create", "POST", {
        cookie: member.cookie,
        body: { ai_client_id: "hermes", scopes: ["mcp:read", "mcp:tools"] },
      }),
      env,
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { pairing_code: string };

    const redeemRes = await handleRedeemPairing(
      makeReq("/api/auth/ai-apps/pairing/redeem", "POST", {
        origin: null,
        body: { pairing_code: created.pairing_code },
      }),
      env,
    );
    expect(redeemRes.status).toBe(200);

    const questRow = await env.DB.prepare(
      "SELECT quest_id FROM member_quests WHERE member_id = ? AND quest_id = 'connect_mcp'",
    )
      .bind(member.id)
      .first<{ quest_id: string }>();
    expect(questRow?.quest_id).toBe("connect_mcp");

    // Backfill test: remove quest row while active grant exists -> GET /api/quests/list restores it.
    await env.DB.prepare("DELETE FROM member_quests WHERE member_id = ? AND quest_id = 'connect_mcp'")
      .bind(member.id)
      .run();
    const backfilledRes = await handleQuestList(
      makeReq("/api/quests/list", "GET", { cookie: member.cookie }),
      env,
    );
    expect(backfilledRes.status).toBe(200);
    const backfilled = (await backfilledRes.json()) as {
      quests: Array<{ quest_id: string; completed: boolean; completed_at: string | null }>;
    };
    expect(backfilled.quests.find((q) => q.quest_id === "connect_mcp")?.completed).toBe(true);

    // Revoked or fully expired grants do NOT backfill connect_mcp.
    const revokedMember = await signupMember("quest-revoked@example.org", { verified: true });
    const nowIso = new Date().toISOString();
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const futureIso = new Date(Date.now() + 3_600_000).toISOString();
    await env.DB.prepare(
      `INSERT INTO ai_client_grants
         (id, member_id, ai_client_id, link_method, scopes, refresh_scopes, access_token_hash, refresh_token_hash, access_expires_at, refresh_expires_at, revoked_at, created_at, updated_at)
       VALUES
         ('rev-g', ?, 'hermes', 'pairing_code', '["mcp:read"]', '["mcp:read"]', 'at-rev-q', 'rt-rev-q', ?, ?, ?, ?, ?),
         ('exp-g', ?, 'goose', 'pairing_code', '["mcp:read"]', '["mcp:read"]', 'at-exp-q', 'rt-exp-q', ?, ?, NULL, ?, ?)`,
    )
      .bind(
        revokedMember.id,
        futureIso,
        futureIso,
        nowIso,
        nowIso,
        nowIso,
        revokedMember.id,
        pastIso,
        pastIso,
        nowIso,
        nowIso,
      )
      .run();

    const noBackfillRes = await handleQuestList(
      makeReq("/api/quests/list", "GET", { cookie: revokedMember.cookie }),
      env,
    );
    expect(noBackfillRes.status).toBe(200);
    const noBackfill = (await noBackfillRes.json()) as {
      quests: Array<{ quest_id: string; completed: boolean }>;
    };
    expect(noBackfill.quests.find((q) => q.quest_id === "connect_mcp")?.completed).toBe(false);
  });

  it("supports OPTIONS CORS preflight on public pairing endpoints and omits wildcard CORS on cookie endpoints", async () => {
    for (const path of [
      "/api/auth/ai-apps/pairing/redeem",
      "/api/auth/ai-apps/token/refresh",
      "/api/auth/ai-apps/token/revoke",
    ]) {
      const opt = await SELF.fetch(`${ORIGIN}${path}`, {
        method: "OPTIONS",
        headers: {
          Origin: "https://inspector.example",
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "Content-Type, Authorization",
        },
      });
      expect(opt.status, path).toBe(204);
      expect(opt.headers.get("Access-Control-Allow-Origin"), path).toBe("*");
      expect(opt.headers.get("Access-Control-Allow-Methods"), path).toContain("POST");
      expect(opt.headers.get("Access-Control-Allow-Methods"), path).toContain("OPTIONS");
      expect(opt.headers.get("Access-Control-Allow-Headers"), path).toContain("Authorization");
    }

    const postBad = await SELF.fetch(`${ORIGIN}/api/auth/ai-apps/pairing/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    expect(postBad.status).toBe(400);
    expect(postBad.headers.get("Access-Control-Allow-Origin")).toBe("*");

    const grantsRes = await SELF.fetch(`${ORIGIN}/api/auth/ai-apps/grants`, { method: "GET" });
    expect(grantsRes.status).toBe(401);
    expect(grantsRes.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("preserves original approved refresh_scopes across downscoped refresh rotations (RFC 6749 #626 / PQ#19)", async () => {
    const member = await signupMember("downscope-pair@example.org", { verified: true });
    const createRes = await handleCreatePairing(
      makeReq("/api/auth/ai-apps/pairing/create", "POST", {
        cookie: member.cookie,
        body: { ai_client_id: "hermes", scopes: ["mcp:read", "mcp:tools", "mcp:write"] },
      }),
      env,
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { pairing_code: string };

    const redeemRes = await handleRedeemPairing(
      makeReq("/api/auth/ai-apps/pairing/redeem", "POST", {
        origin: null,
        body: { pairing_code: created.pairing_code },
      }),
      env,
    );
    expect(redeemRes.status).toBe(200);
    const initial = (await redeemRes.json()) as { refresh_token: string; scope: string };
    expect(initial.scope).toBe("mcp:read mcp:tools mcp:write");

    // 1. Downscope to mcp:read only.
    const narrowRes = await handleRefreshToken(
      makeReq("/api/auth/ai-apps/token/refresh", "POST", {
        origin: null,
        body: { refresh_token: initial.refresh_token, scope: "mcp:read" },
      }),
      env,
    );
    expect(narrowRes.status).toBe(200);
    const narrowed = (await narrowRes.json()) as { refresh_token: string; scope: string };
    expect(narrowed.scope).toBe("mcp:read");

    // 2. Refresh again requesting originally approved scopes.
    const widenBackRes = await handleRefreshToken(
      makeReq("/api/auth/ai-apps/token/refresh", "POST", {
        origin: null,
        body: { refresh_token: narrowed.refresh_token, scope: "mcp:read mcp:write" },
      }),
      env,
    );
    expect(widenBackRes.status).toBe(200);
    const widened = (await widenBackRes.json()) as { refresh_token: string; scope: string };
    expect(widened.scope).toBe("mcp:read mcp:write");

    // 3. Omitting scope restores full original approved scopes.
    const fullRes = await handleRefreshToken(
      makeReq("/api/auth/ai-apps/token/refresh", "POST", {
        origin: null,
        body: { refresh_token: widened.refresh_token },
      }),
      env,
    );
    expect(fullRes.status).toBe(200);
    const full = (await fullRes.json()) as { refresh_token: string; scope: string };
    expect(full.scope).toBe("mcp:read mcp:tools mcp:write");

    // 4. Requesting a scope that was never approved still fails.
    const invalidScopeRes = await handleRefreshToken(
      makeReq("/api/auth/ai-apps/token/refresh", "POST", {
        origin: null,
        body: { refresh_token: full.refresh_token, scope: "profile:read" },
      }),
      env,
    );
    expect(invalidScopeRes.status).toBe(400);
    expect(await invalidScopeRes.json()).toEqual({ error: "invalid_scope" });
  });
});
