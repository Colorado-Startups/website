import { createExecutionContext, SELF, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { SESSION_COOKIE_NAME } from "../../../worker/lib/auth";
import { handleListGrants } from "../../../worker/routes/auth/ai-apps";
import {
  handleAuthorizationServerMetadata,
  handleAuthorize,
  handleProtectedResourceMetadata,
  handleRegister,
  handleRevoke,
  handleToken,
} from "../../../worker/routes/auth/ai-oauth";
import { handle as handleSignup } from "../../../worker/routes/auth/signup";
import { resendHandlers } from "../l6/resend-handlers";
import { server } from "../server";

const ORIGIN = "https://coloradostartups.org";

let ipSeq = 1;
const nextIp = () => `198.51.100.${(ipSeq++ % 240) + 1}`;

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

function makeReq(
  path: string,
  method: string,
  opts: {
    body?: unknown;
    form?: Record<string, string>;
    origin?: string | null;
    cookie?: string;
  } = {},
): Request {
  const headers = new Headers({ "CF-Connecting-IP": nextIp() });
  if (opts.origin !== null) headers.set("Origin", opts.origin ?? ORIGIN);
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

function extractCookiePair(res: Response, name: string): string | null {
  const h = res.headers as Headers & { getSetCookie?: () => string[] };
  const cookies = typeof h.getSetCookie === "function" ? h.getSetCookie() : [];
  for (const c of cookies) {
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

async function signupMember(email: string, verified = true): Promise<{ id: string; cookie: string }> {
  const resend = resendHandlers();
  server.use(...resend.handlers);
  const res = await runWithCtx((ctx) =>
    handleSignup(
      makeReq("/api/auth/signup", "POST", {
        body: {
          email,
          password: "correct-horse-battery-staple",
          display_name: "OAuth Tester",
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
  const cookie = extractCookiePair(res, SESSION_COOKIE_NAME)!;
  const row = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  expect(row?.id).toBeTruthy();
  if (verified) {
    await env.DB.prepare("UPDATE community_members SET email_verified_at = ? WHERE id = ?")
      .bind(new Date().toISOString(), row!.id)
      .run();
  }
  return { id: row!.id, cookie };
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

describe("OAuth 2.1 + CIMD MCP authorization plane", () => {
  it("serves RFC 9728 protected resource metadata and RFC 8414 authorization server metadata", async () => {
    const prmRoot = await SELF.fetch(`${ORIGIN}/.well-known/oauth-protected-resource`);
    expect(prmRoot.status).toBe(200);
    expect(await prmRoot.json()).toMatchObject({
      resource: `${ORIGIN}/mcp`,
      authorization_servers: [ORIGIN],
      bearer_methods_supported: ["header"],
    });

    const prmMcp = await handleProtectedResourceMetadata(
      makeReq("/.well-known/oauth-protected-resource/mcp", "GET"),
      env,
      "mcp",
    );
    expect(prmMcp.status).toBe(200);
    expect(((await prmMcp.json()) as { resource: string }).resource).toBe(`${ORIGIN}/mcp`);

    const prmKeeper = await SELF.fetch(`${ORIGIN}/.well-known/oauth-protected-resource/mcp/leaderbeard`);
    expect(prmKeeper.status).toBe(200);
    expect(((await prmKeeper.json()) as { resource: string }).resource).toBe(`${ORIGIN}/mcp/leaderbeard`);

    const prmBad = await SELF.fetch(`${ORIGIN}/.well-known/oauth-protected-resource/mcp/nonexistent`);
    expect(prmBad.status).toBe(404);

    const asRes = await handleAuthorizationServerMetadata(
      makeReq("/.well-known/oauth-authorization-server", "GET"),
    );
    expect(asRes.status).toBe(200);
    expect(await asRes.json()).toMatchObject({
      issuer: ORIGIN,
      authorization_endpoint: `${ORIGIN}/oauth/authorize/`,
      token_endpoint: `${ORIGIN}/api/ai-oauth/token`,
      registration_endpoint: `${ORIGIN}/api/ai-oauth/register`,
      revocation_endpoint: `${ORIGIN}/api/ai-oauth/revoke`,
      client_id_metadata_document_supported: true,
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
    });
  });

  it("runs the full DCR PKCE S256 flow: register -> authorize GET/POST -> token -> refresh -> revoke", async () => {
    const member = await signupMember("dcr@example.org", true);
    const pkce = await createPkcePair();
    const redirectUri = "http://127.0.0.1:43210/cb";

    const regRes = await handleRegister(
      makeReq("/api/ai-oauth/register", "POST", {
        origin: null,
        body: {
          client_name: "Local CLI",
          redirect_uris: [redirectUri],
          ai_client_id: "hermes",
          scope: "mcp:read mcp:tools",
        },
      }),
      env,
    );
    expect(regRes.status).toBe(201);
    const reg = (await regRes.json()) as { client_id: string };
    expect(reg.client_id).toMatch(/^pqai_/);

    const qs = new URLSearchParams({
      response_type: "code",
      client_id: reg.client_id,
      redirect_uri: redirectUri,
      code_challenge: pkce.challenge,
      code_challenge_method: "S256",
      scope: "mcp:read mcp:tools",
      state: "xyz-state",
    }).toString();

    // Unauthenticated preview returns 401.
    expect((await handleAuthorize(makeReq(`/api/ai-oauth/authorize?${qs}`, "GET"), env)).status).toBe(401);

    // Authenticated preview returns metadata.
    const prevRes = await handleAuthorize(
      makeReq(`/api/ai-oauth/authorize?${qs}`, "GET", { cookie: member.cookie }),
      env,
    );
    expect(prevRes.status).toBe(200);
    expect(await prevRes.json()).toMatchObject({
      ok: true,
      client: { client_id: reg.client_id, client_name: "Local CLI", is_cimd: false },
      redirect_uri: redirectUri,
      scopes: ["mcp:read", "mcp:tools"],
      resource: `${ORIGIN}/mcp`,
      state: "xyz-state",
    });

    // Cross-origin CSRF blocked on POST approve.
    const csrfRes = await handleAuthorize(
      makeReq("/api/ai-oauth/authorize", "POST", {
        cookie: member.cookie,
        origin: "https://evil.example",
        body: {
          response_type: "code",
          client_id: reg.client_id,
          redirect_uri: redirectUri,
          code_challenge: pkce.challenge,
          code_challenge_method: "S256",
          scopes: ["mcp:read", "mcp:tools"],
          state: "xyz-state",
        },
      }),
      env,
    );
    expect(csrfRes.status).toBe(403);

    // Approve issues auth code and validated callback_url.
    const approveRes = await handleAuthorize(
      makeReq("/api/ai-oauth/authorize", "POST", {
        cookie: member.cookie,
        body: {
          response_type: "code",
          client_id: reg.client_id,
          redirect_uri: redirectUri,
          code_challenge: pkce.challenge,
          code_challenge_method: "S256",
          scopes: ["mcp:read", "mcp:tools"],
          state: "xyz-state",
        },
      }),
      env,
    );
    expect(approveRes.status).toBe(200);
    const approved = (await approveRes.json()) as { code: string; callback_url: string };
    expect(approved.callback_url).toContain(`code=${encodeURIComponent(approved.code)}`);
    expect(approved.callback_url).toContain("state=xyz-state");

    // Exchange auth code with trailing-slash resource variant (must normalize cleanly, not burn code).
    const tokenRes = await handleToken(
      makeReq("/api/ai-oauth/token", "POST", {
        origin: null,
        form: {
          grant_type: "authorization_code",
          code: approved.code,
          client_id: reg.client_id,
          redirect_uri: redirectUri,
          code_verifier: pkce.verifier,
          resource: `${ORIGIN}/mcp/`,
        },
      }),
      env,
    );
    expect(tokenRes.status).toBe(200);
    const tokens = (await tokenRes.json()) as { access_token: string; refresh_token: string };
    expect(tokens.access_token).toMatch(/^pqat_/);

    // Invalid scope tokens (e.g. foo!) must fail with 400 invalid_scope instead of silently falling back.
    const badReg = await handleRegister(
      makeReq("/api/ai-oauth/register", "POST", {
        origin: null,
        body: { client_name: "Bad Scope", redirect_uris: [redirectUri], scope: "foo!" },
      }),
      env,
    );
    expect(badReg.status).toBe(400);
    expect(await badReg.json()).toEqual({ error: "invalid_scope" });

    const badPrev = await handleAuthorize(
      makeReq(`/api/ai-oauth/authorize?${qs}&scope=foo!`.replace("scope=mcp%3Aread+mcp%3Atools&", ""), "GET", {
        cookie: member.cookie,
      }),
      env,
    );
    expect(badPrev.status).toBe(400);
    const badPrevJson = (await badPrev.json()) as { error: string; error_redirect_url?: string };
    expect(badPrevJson.error).toBe("invalid_scope");
    expect(badPrevJson.error_redirect_url).toBe(`${redirectUri}?error=invalid_scope&state=xyz-state`);

    const badApprove = await handleAuthorize(
      makeReq("/api/ai-oauth/authorize", "POST", {
        cookie: member.cookie,
        body: {
          response_type: "code",
          client_id: reg.client_id,
          redirect_uri: redirectUri,
          code_challenge: pkce.challenge,
          code_challenge_method: "S256",
          scope: "foo!",
        },
      }),
      env,
    );
    expect(badApprove.status).toBe(400);
    expect(await badApprove.json()).toEqual({ error: "invalid_scope" });

    const badRefresh = await handleToken(
      makeReq("/api/ai-oauth/token", "POST", {
        origin: null,
        form: {
          grant_type: "refresh_token",
          refresh_token: tokens.refresh_token,
          client_id: reg.client_id,
          scope: "foo!",
        },
      }),
      env,
    );
    expect(badRefresh.status).toBe(400);
    expect(await badRefresh.json()).toEqual({ error: "invalid_scope" });

    // Refresh rotates tokens.
    const refreshRes = await handleToken(
      makeReq("/api/ai-oauth/token", "POST", {
        origin: null,
        form: {
          grant_type: "refresh_token",
          refresh_token: tokens.refresh_token,
          client_id: reg.client_id,
        },
      }),
      env,
    );
    expect(refreshRes.status).toBe(200);
    const rotated = (await refreshRes.json()) as { access_token: string };
    expect(rotated.access_token).not.toBe(tokens.access_token);

    // Revoke returns 200 (RFC 7009).
    const revokeRes = await handleRevoke(
      makeReq("/api/ai-oauth/revoke", "POST", {
        origin: null,
        form: { token: rotated.access_token, client_id: reg.client_id },
      }),
      env,
    );
    expect(revokeRes.status).toBe(200);
    expect(await revokeRes.json()).toEqual({ ok: true });
  });

  it("supports SSRF-safe CIMD authorization, caches metadata, enforces email verification, and rejects bad docs", async () => {
    const member = await signupMember("cimd@example.org", true);
    const unverified = await signupMember("unv-cimd@example.org", false);
    const cimdUrl = "https://demo-mcp.example/oauth/client-metadata.json";
    const redirectUri = "https://demo-mcp.example/callback";
    const pkce = await createPkcePair();
    let fetchCount = 0;

    server.use(
      http.get(cimdUrl, () => {
        fetchCount += 1;
        return HttpResponse.json({
          client_id: cimdUrl,
          client_name: "Demo CIMD App",
          client_uri: "https://demo-mcp.example",
          redirect_uris: [redirectUri],
          token_endpoint_auth_method: "none",
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          scope: "mcp:read mcp:tools",
        });
      }),
      http.get("https://redir-mcp.example/meta.json", () =>
        new HttpResponse(null, { status: 302, headers: { Location: "https://evil.example/meta.json" } }),
      ),
      http.get("https://mismatch-mcp.example/meta.json", () =>
        HttpResponse.json({
          client_id: "https://spoofed.example/meta.json",
          redirect_uris: ["https://mismatch-mcp.example/cb"],
        }),
      ),
    );

    const qs = new URLSearchParams({
      response_type: "code",
      client_id: cimdUrl,
      redirect_uri: redirectUri,
      code_challenge: pkce.challenge,
      code_challenge_method: "S256",
      scope: "mcp:read",
    }).toString();

    // Unverified email rejected.
    const unvRes = await handleAuthorize(
      makeReq(`/api/ai-oauth/authorize?${qs}`, "GET", { cookie: unverified.cookie }),
      env,
    );
    expect(unvRes.status).toBe(403);
    expect(await unvRes.json()).toEqual({ error: "email_unverified" });

    // Verified preview fetches CIMD once.
    const prevRes = await handleAuthorize(
      makeReq(`/api/ai-oauth/authorize?${qs}`, "GET", { cookie: member.cookie }),
      env,
    );
    expect(prevRes.status).toBe(200);
    expect(await prevRes.json()).toMatchObject({
      ok: true,
      client: {
        client_id: cimdUrl,
        client_name: "Demo CIMD App",
        client_host: "demo-mcp.example",
        client_uri: "https://demo-mcp.example/",
        is_cimd: true,
      },
    });
    expect(fetchCount).toBe(1);

    // Approve reuses cached CIMD client without re-fetching.
    const approveRes = await handleAuthorize(
      makeReq("/api/ai-oauth/authorize", "POST", {
        cookie: member.cookie,
        body: {
          response_type: "code",
          client_id: cimdUrl,
          redirect_uri: redirectUri,
          code_challenge: pkce.challenge,
          code_challenge_method: "S256",
          scopes: ["mcp:read"],
        },
      }),
      env,
    );
    expect(approveRes.status).toBe(200);
    expect(fetchCount).toBe(1);
    const approved = (await approveRes.json()) as { code: string };

    // Token exchange succeeds and shows up in /api/auth/ai-apps/grants.
    const tokenRes = await handleToken(
      makeReq("/api/ai-oauth/token", "POST", {
        origin: null,
        form: {
          grant_type: "authorization_code",
          code: approved.code,
          client_id: cimdUrl,
          redirect_uri: redirectUri,
          code_verifier: pkce.verifier,
        },
      }),
      env,
    );
    expect(tokenRes.status).toBe(200);

    const grantsRes = await handleListGrants(
      makeReq("/api/auth/ai-apps/grants", "GET", { cookie: member.cookie }),
      env,
    );
    const grants = (await grantsRes.json()) as { grants: Array<{ client_id: string }> };
    expect(grants.grants).toHaveLength(1);
    expect(grants.grants[0]?.client_id).toBe(cimdUrl);

    // Redirect and client_id mismatch rejected.
    const redirQs = new URLSearchParams({
      response_type: "code",
      client_id: "https://redir-mcp.example/meta.json",
      redirect_uri: "https://redir-mcp.example/cb",
      code_challenge: pkce.challenge,
      code_challenge_method: "S256",
    }).toString();
    expect(
      (await handleAuthorize(makeReq(`/api/ai-oauth/authorize?${redirQs}`, "GET", { cookie: member.cookie }), env))
        .status,
    ).toBe(502);

    const mismatchQs = new URLSearchParams({
      response_type: "code",
      client_id: "https://mismatch-mcp.example/meta.json",
      redirect_uri: "https://mismatch-mcp.example/cb",
      code_challenge: pkce.challenge,
      code_challenge_method: "S256",
    }).toString();
    expect(
      (await handleAuthorize(makeReq(`/api/ai-oauth/authorize?${mismatchQs}`, "GET", { cookie: member.cookie }), env))
        .status,
    ).toBe(400);
  });

  it("auto-completes connect_mcp on OAuth 2.1 code exchange (not failed PKCE) and preserves refresh_scopes", async () => {
    const member = await signupMember("oauth-quest@example.org", true);
    const pkce = await createPkcePair();
    const redirectUri = "http://127.0.0.1:43211/cb";

    const regRes = await handleRegister(
      makeReq("/api/ai-oauth/register", "POST", {
        origin: null,
        body: {
          client_name: "Quest OAuth CLI",
          redirect_uris: [redirectUri],
          ai_client_id: "hermes",
          scope: "mcp:read mcp:tools mcp:write",
        },
      }),
      env,
    );
    expect(regRes.status).toBe(201);
    const reg = (await regRes.json()) as { client_id: string };

    // Failed PKCE exchange must NOT complete connect_mcp.
    const badApprove = await handleAuthorize(
      makeReq("/api/ai-oauth/authorize", "POST", {
        cookie: member.cookie,
        body: {
          response_type: "code",
          client_id: reg.client_id,
          redirect_uri: redirectUri,
          code_challenge: pkce.challenge,
          code_challenge_method: "S256",
          scope: "mcp:read mcp:write",
        },
      }),
      env,
    );
    expect(badApprove.status).toBe(200);
    const badCode = ((await badApprove.json()) as { code: string }).code;

    const badToken = await handleToken(
      makeReq("/api/ai-oauth/token", "POST", {
        origin: null,
        form: {
          grant_type: "authorization_code",
          code: badCode,
          client_id: reg.client_id,
          redirect_uri: redirectUri,
          code_verifier: "wrong-verifier-value-that-is-over-43-characters-long",
        },
      }),
      env,
    );
    expect(badToken.status).toBe(400);
    expect(
      await env.DB.prepare("SELECT quest_id FROM member_quests WHERE member_id = ? AND quest_id = 'connect_mcp'")
        .bind(member.id)
        .first(),
    ).toBeNull();

    // Valid exchange auto-completes connect_mcp and supports downscoped -> original-scope refresh.
    const approve = await handleAuthorize(
      makeReq("/api/ai-oauth/authorize", "POST", {
        cookie: member.cookie,
        body: {
          response_type: "code",
          client_id: reg.client_id,
          redirect_uri: redirectUri,
          code_challenge: pkce.challenge,
          code_challenge_method: "S256",
          scope: "mcp:read mcp:write",
        },
      }),
      env,
    );
    expect(approve.status).toBe(200);
    const code = ((await approve.json()) as { code: string }).code;

    const tokenRes = await handleToken(
      makeReq("/api/ai-oauth/token", "POST", {
        origin: null,
        form: {
          grant_type: "authorization_code",
          code,
          client_id: reg.client_id,
          redirect_uri: redirectUri,
          code_verifier: pkce.verifier,
        },
      }),
      env,
    );
    expect(tokenRes.status).toBe(200);
    const tokens = (await tokenRes.json()) as { refresh_token: string; scope: string };
    expect(tokens.scope).toBe("mcp:read mcp:write");

    const questRow = await env.DB.prepare(
      "SELECT quest_id FROM member_quests WHERE member_id = ? AND quest_id = 'connect_mcp'",
    )
      .bind(member.id)
      .first<{ quest_id: string }>();
    expect(questRow?.quest_id).toBe("connect_mcp");

    const narrowRes = await handleToken(
      makeReq("/api/ai-oauth/token", "POST", {
        origin: null,
        form: {
          grant_type: "refresh_token",
          refresh_token: tokens.refresh_token,
          client_id: reg.client_id,
          scope: "mcp:read",
        },
      }),
      env,
    );
    expect(narrowRes.status).toBe(200);
    const narrowed = (await narrowRes.json()) as { refresh_token: string; scope: string };
    expect(narrowed.scope).toBe("mcp:read");

    const restoreRes = await handleToken(
      makeReq("/api/ai-oauth/token", "POST", {
        origin: null,
        form: {
          grant_type: "refresh_token",
          refresh_token: narrowed.refresh_token,
          client_id: reg.client_id,
          scope: "mcp:read mcp:write",
        },
      }),
      env,
    );
    expect(restoreRes.status).toBe(200);
    expect(((await restoreRes.json()) as { scope: string }).scope).toBe("mcp:read mcp:write");
  });

  it("handles CORS OPTIONS preflight and headers on public OAuth 2.1 discovery, register, token, and revoke endpoints", async () => {
    for (const path of [
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/mcp",
      "/.well-known/oauth-protected-resource/mcp/leaderbeard",
      "/.well-known/oauth-authorization-server",
    ]) {
      const opt = await SELF.fetch(`${ORIGIN}${path}`, { method: "OPTIONS" });
      expect(opt.status, path).toBe(204);
      expect(opt.headers.get("Access-Control-Allow-Origin"), path).toBe("*");
      expect(opt.headers.get("Access-Control-Allow-Methods"), path).toContain("OPTIONS");
      expect(opt.headers.get("Access-Control-Allow-Methods"), path).toContain("GET");
    }

    for (const path of ["/api/ai-oauth/register", "/api/ai-oauth/token", "/api/ai-oauth/revoke"]) {
      const opt = await SELF.fetch(`${ORIGIN}${path}`, { method: "OPTIONS" });
      expect(opt.status, path).toBe(204);
      expect(opt.headers.get("Access-Control-Allow-Origin"), path).toBe("*");
      expect(opt.headers.get("Access-Control-Allow-Methods"), path).toContain("POST");
      expect(opt.headers.get("Access-Control-Allow-Methods"), path).toContain("OPTIONS");
      expect(opt.headers.get("Access-Control-Allow-Headers"), path).toContain("MCP-Protocol-Version");
    }

    const badToken = await SELF.fetch(`${ORIGIN}/api/ai-oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    expect(badToken.status).toBe(400);
    expect(badToken.headers.get("Access-Control-Allow-Origin")).toBe("*");

    // Session-gated authorize endpoint stays non-CORS and refuses OPTIONS with 405.
    const authzOpt = await SELF.fetch(`${ORIGIN}/api/ai-oauth/authorize`, { method: "OPTIONS" });
    expect(authzOpt.status).toBe(405);
    expect(authzOpt.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("keeps legacy /mcp/resourzeus OAuth protected-resource metadata and scoped grants working with Deprecation headers", async () => {
    const metaRes = await handleProtectedResourceMetadata(
      makeReq("/.well-known/oauth-protected-resource/mcp/resourzeus", "GET", { origin: null }),
      env,
      "mcp/resourzeus",
    );
    expect(metaRes.status).toBe(200);
    expect(metaRes.headers.get("Deprecation")).toBe("true");
    expect(metaRes.headers.get("Link")).toBe(`<${ORIGIN}/mcp/knowstor>; rel="successor-version"`);
    const meta = (await metaRes.json()) as { resource: string };
    expect(meta.resource).toBe(`${ORIGIN}/mcp/resourzeus`);

    const member = await signupMember("legacy-rz-oauth@example.org", true);
    const redirectUri = "http://127.0.0.1:4444/cb";
    const regRes = await handleRegister(
      makeReq("/api/ai-oauth/register", "POST", {
        origin: null,
        body: { client_name: "Legacy RZ", redirect_uris: [redirectUri] },
      }),
      env,
    );
    const reg = (await regRes.json()) as { client_id: string };
    const pkce = await createPkcePair();
    const approveRes = await handleAuthorize(
      makeReq("/api/ai-oauth/authorize", "POST", {
        cookie: member.cookie,
        body: {
          response_type: "code",
          client_id: reg.client_id,
          redirect_uri: redirectUri,
          code_challenge: pkce.challenge,
          code_challenge_method: "S256",
          scope: "mcp:read",
          resource: `${ORIGIN}/mcp/resourzeus`,
        },
      }),
      env,
    );
    expect(approveRes.status).toBe(200);
    const approved = (await approveRes.json()) as { code: string };
    const tokenRes = await handleToken(
      makeReq("/api/ai-oauth/token", "POST", {
        origin: null,
        form: {
          grant_type: "authorization_code",
          code: approved.code,
          client_id: reg.client_id,
          redirect_uri: redirectUri,
          code_verifier: pkce.verifier,
          resource: `${ORIGIN}/mcp/resourzeus`,
        },
      }),
      env,
    );
    expect(tokenRes.status).toBe(200);
    const tokens = (await tokenRes.json()) as { access_token: string };

    const okCall = await SELF.fetch(`${ORIGIN}/mcp/resourzeus`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${tokens.access_token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } } }),
    });
    expect(okCall.status).toBe(200);
    expect(okCall.headers.get("Deprecation")).toBe("true");
    expect(okCall.headers.get("Link")).toBe(`<${ORIGIN}/mcp/knowstor>; rel="successor-version"`);

    const wrongTopic = await SELF.fetch(`${ORIGIN}/mcp/perkules`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${tokens.access_token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } } }),
    });
    expect(wrongTopic.status).toBe(401);
  });

  it("rejects split/extended and retired AI client IDs on DCR register and authorize without alias collisions", async () => {
    const member = await signupMember("split-dcr@example.com");
    const redirectUri = "http://127.0.0.1:43123/callback";

    for (const badId of ["codex", "codex-cli", "grok-chat", "grok-web", "deepseek-harness", "boodlebox"]) {
      const regRes = await handleRegister(
        makeReq("/api/ai-oauth/register", "POST", {
          origin: null,
          body: {
            client_name: `Test ${badId}`,
            redirect_uris: [redirectUri],
            ai_client_id: badId,
            scope: "mcp:read",
          },
        }),
        env,
      );
      expect(regRes.status, `register ${badId}`).toBe(400);
      expect(await regRes.json()).toEqual({ error: "invalid_ai_client" });
    }

    const clientRows = await env.DB.prepare("SELECT COUNT(*) AS n FROM ai_oauth_clients").first<{ n: number }>();
    expect(clientRows?.n).toBe(0);

    // Valid split parents ("openai" and "grok" = Grok Build) register cleanly under their own IDs.
    const okRegRes = await handleRegister(
      makeReq("/api/ai-oauth/register", "POST", {
        origin: null,
        body: {
          client_name: "ChatGPT",
          redirect_uris: [redirectUri],
          ai_client_id: "openai",
          scope: "mcp:read",
        },
      }),
      env,
    );
    expect(okRegRes.status).toBe(201);
    const okReg = (await okRegRes.json()) as { client_id: string; ai_client_id: string };
    expect(okReg.ai_client_id).toBe("openai");

    const okGrokRes = await handleRegister(
      makeReq("/api/ai-oauth/register", "POST", {
        origin: null,
        body: {
          client_name: "Grok Build",
          redirect_uris: [redirectUri],
          ai_client_id: "grok",
          scope: "mcp:read",
        },
      }),
      env,
    );
    expect(okGrokRes.status).toBe(201);
    const okGrok = (await okGrokRes.json()) as { client_id: string; ai_client_id: string };
    expect(okGrok.ai_client_id).toBe("grok");

    // Legacy published Grok Build alias ("grok-desktop") also registers cleanly under "grok".
    const okGrokDesktopRes = await handleRegister(
      makeReq("/api/ai-oauth/register", "POST", {
        origin: null,
        body: {
          client_name: "Grok Build Desktop",
          redirect_uris: [redirectUri],
          ai_client_id: "grok-desktop",
          scope: "mcp:read",
        },
      }),
      env,
    );
    expect(okGrokDesktopRes.status).toBe(201);
    const okGrokDesktop = (await okGrokDesktopRes.json()) as { client_id: string; ai_client_id: string };
    expect(okGrokDesktop.ai_client_id).toBe("grok");

    const pkce = await createPkcePair();
    for (const badId of ["codex", "grok-chat", "boodlebox"]) {
      const authRes = await handleAuthorize(
        makeReq("/api/ai-oauth/authorize", "POST", {
          cookie: member.cookie,
          body: {
            response_type: "code",
            client_id: okReg.client_id,
            redirect_uri: redirectUri,
            code_challenge: pkce.challenge,
            code_challenge_method: "S256",
            scope: "mcp:read",
            ai_client_id: badId,
          },
        }),
        env,
      );
      expect(authRes.status, `authorize ${badId}`).toBe(400);
      expect(await authRes.json()).toEqual({ error: "invalid_ai_client" });
    }

    const codeRows = await env.DB.prepare("SELECT COUNT(*) AS n FROM ai_oauth_auth_codes").first<{ n: number }>();
    expect(codeRows?.n).toBe(0);
  });

  it("verifies regional MCP tokens only via internal Service Binding hostname and accepts canonical regional resources", async () => {
    const member = await signupMember("regional-oauth@example.com");
    const redirectUri = "https://claude.ai/api/mcp/auth_callback";
    const regRes = await handleRegister(
      makeReq("/api/ai-oauth/register", "POST", {
        origin: null,
        body: {
          client_name: "Regional Test Client",
          redirect_uris: [redirectUri],
          ai_client_id: "claude",
          scope: "mcp:read",
        },
      }),
      env,
    );
    expect(regRes.status).toBe(201);
    const { client_id } = (await regRes.json()) as { client_id: string };

    const pkce = await createPkcePair();
    const regionalResource = "https://photonmountain.co/mcp";

    // Reject foreign non-regional resource origins.
    const badRes = await handleAuthorize(
      makeReq("/api/ai-oauth/authorize", "POST", {
        cookie: member.cookie,
        body: {
          response_type: "code",
          client_id,
          redirect_uri: redirectUri,
          code_challenge: pkce.challenge,
          code_challenge_method: "S256",
          scope: "mcp:read",
          resource: "https://evil.example/mcp",
        },
      }),
      env,
    );
    expect(badRes.status).toBe(400);

    // Accept canonical regional resource and exchange code for token.
    const authRes = await handleAuthorize(
      makeReq("/api/ai-oauth/authorize", "POST", {
        cookie: member.cookie,
        body: {
          response_type: "code",
          client_id,
          redirect_uri: redirectUri,
          code_challenge: pkce.challenge,
          code_challenge_method: "S256",
          scope: "mcp:read",
          resource: regionalResource,
        },
      }),
      env,
    );
    expect(authRes.status).toBe(200);
    const { code } = (await authRes.json()) as { code: string };

    const tokenRes = await handleToken(
      makeReq("/api/ai-oauth/token", "POST", {
        origin: null,
        form: {
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
          client_id,
          code_verifier: pkce.verifier,
          resource: regionalResource,
        },
      }),
      env,
    );
    expect(tokenRes.status).toBe(200);
    const { access_token } = (await tokenRes.json()) as { access_token: string };

    // Public hostname must never expose the internal verifier.
    const publicRes = await SELF.fetch(`${ORIGIN}/api/_internal/verify-mcp-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: access_token, expectedResource: regionalResource }),
    });
    expect(publicRes.status).toBe(404);

    // Internal Service Binding hostname: GET rejected with 405.
    const getRes = await SELF.fetch("https://internal.coloradostartups.service/api/_internal/verify-mcp-token", {
      method: "GET",
    });
    expect(getRes.status).toBe(405);

    // Valid token for matching regional resource succeeds.
    const okRes = await SELF.fetch("https://internal.coloradostartups.service/api/_internal/verify-mcp-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: access_token, expectedResource: regionalResource }),
    });
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as { ok: boolean; memberId: string; scopes: string[] };
    expect(okBody.ok).toBe(true);
    expect(okBody.memberId).toBe(member.id);
    expect(okBody.scopes).toContain("mcp:read");

    // Wrong audience fails with 401.
    const wrongAudRes = await SELF.fetch("https://internal.coloradostartups.service/api/_internal/verify-mcp-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: access_token, expectedResource: "https://thermamesa.co/mcp" }),
    });
    expect(wrongAudRes.status).toBe(401);

    // Whitespace token fails with 400.
    const wsRes = await SELF.fetch("https://internal.coloradostartups.service/api/_internal/verify-mcp-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: "bad token", expectedResource: regionalResource }),
    });
    expect(wsRes.status).toBe(400);
  });
});
