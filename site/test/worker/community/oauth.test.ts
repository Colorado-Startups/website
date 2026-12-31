import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";

import {
  createMemberSession,
  hashPassword,
  LOGGED_IN_COOKIE_NAME,
  SESSION_COOKIE_NAME,
} from "../../../worker/lib/auth";
import { OAUTH_PROVIDER_IDS, type OAuthProviderId } from "../../../src/lib/auth/oauth-catalog";
import { findRoute } from "../../../worker/routes";
import { handle as handleDelete } from "../../../worker/routes/account/delete";
import { handle as handleExport } from "../../../worker/routes/account/export";
import { handleUnlink } from "../../../worker/routes/account/oauth";
import { handle as handleSettings } from "../../../worker/routes/account/settings";
import {
  handleBlueskyClientMetadata,
  handleCallback,
  handleComplete,
  handleProviders,
  handleStart,
  OAUTH_PENDING_COOKIE,
  OAUTH_STATE_COOKIE,
} from "../../../worker/routes/auth/oauth";
import { resendHandlers } from "../l6/resend-handlers";
import { server } from "../server";

const ORIGIN = "https://coloradostartups.org";
const STATE_SECRET = "test-oauth-state-secret-32-bytes-minimum";
const PEPPER = "test-password-pepper-32-bytes-minimum";

let ipSeq = 1;
const nextIp = () => `203.0.113.${(ipSeq++ % 240) + 1}`;

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function b64uJson(value: unknown): string {
  return base64Url(new TextEncoder().encode(JSON.stringify(value)));
}

function arrayBufferToPem(buf: ArrayBuffer, label: string): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]!);
  const b64 = btoa(binary).match(/.{1,64}/g)?.join("\n") ?? "";
  return `-----BEGIN ${label}-----\n${b64}\n-----END ${label}-----`;
}

async function generateTestApplePkcs8(): Promise<string> {
  const pair = (await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  return arrayBufferToPem(pkcs8, "PRIVATE KEY");
}

async function generateTestRsaJwtSigner(kid: string) {
  const pair = (await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const pubJwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey & {
    kid?: string;
    alg?: string;
    use?: string;
  };
  pubJwk.kid = kid;
  pubJwk.alg = "RS256";
  pubJwk.use = "sig";

  const signJwt = async (claims: Record<string, unknown>): Promise<string> => {
    const header = b64uJson({ alg: "RS256", kid, typ: "JWT" });
    const payload = b64uJson(claims);
    const input = `${header}.${payload}`;
    const sig = new Uint8Array(
      await crypto.subtle.sign(
        { name: "RSASSA-PKCS1-v1_5" },
        pair.privateKey,
        new TextEncoder().encode(input),
      ),
    );
    return `${input}.${base64Url(sig)}`;
  };
  return { jwks: { keys: [pubJwk] }, signJwt };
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
    if (first.startsWith(`${name}=`) && first.length > name.length + 1) return first;
  }
  return null;
}

function testEnv(overrides: Partial<Env> = {}): Env {
  return {
    ...env,
    OAUTH_STATE_SECRET: STATE_SECRET,
    PASSWORD_PEPPER: PEPPER,
    HUGGINGFACE_CLIENT_ID: "hf-id",
    HUGGINGFACE_CLIENT_SECRET: "hf-secret",
    GITHUB_OAUTH_CLIENT_ID: "gh-id",
    GITHUB_OAUTH_CLIENT_SECRET: "gh-secret",
    CLAUDE_CLIENT_ID: "claude-id",
    CLAUDE_CLIENT_SECRET: "claude-secret",
    OPENAI_CLIENT_ID: "oaiapp_test",
    OPENAI_CLIENT_SECRET: "oai-secret",
    GOOGLE_OAUTH_CLIENT_ID: "google-id",
    GOOGLE_OAUTH_CLIENT_SECRET: "google-secret",
    MICROSOFT_OAUTH_CLIENT_ID: "ms-id",
    MICROSOFT_OAUTH_CLIENT_SECRET: "ms-secret",
    CIVITAI_CLIENT_ID: "civitai-id",
    CIVITAI_CLIENT_SECRET: "civitai-secret",
    DISCORD_CLIENT_ID: "discord-id",
    DISCORD_CLIENT_SECRET: "discord-secret",
    GITLAB_CLIENT_ID: "gitlab-id",
    GITLAB_CLIENT_SECRET: "gitlab-secret",
    KAGGLE_CLIENT_ID: "kaggle-id",
    LINKEDIN_OAUTH_CLIENT_ID: "li-id",
    LINKEDIN_OAUTH_CLIENT_SECRET: "li-secret",
    SLACK_OAUTH_CLIENT_ID: "slack-id",
    SLACK_OAUTH_CLIENT_SECRET: "slack-secret",
    ORCID_CLIENT_ID: "orcid-id",
    ORCID_CLIENT_SECRET: "orcid-secret",
    ...overrides,
  };
}

async function runWithCtx(fn: (ctx: ExecutionContext) => Promise<Response>): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await fn(ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

async function startOAuth(provider: OAuthProviderId, e: Env, query = "", cookie = "") {
  const headers = new Headers({ "CF-Connecting-IP": nextIp() });
  if (cookie) headers.set("Cookie", cookie);
  const req = new Request(`${ORIGIN}/api/auth/oauth/${provider}/start${query}`, { headers });
  const res = await handleStart(provider, req, e);
  const location = res.headers.get("Location") ?? "";
  const stateCookie = extractCookiePair(res, OAUTH_STATE_COOKIE);
  const authUrl = location.startsWith("http") ? new URL(location) : null;
  return { res, location, authUrl, stateCookie, rawCookies: getSetCookies(res) };
}

afterEach(async () => {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM member_oauth_identities"),
    env.DB.prepare("DELETE FROM member_sessions"),
    env.DB.prepare("DELETE FROM member_auth_tokens"),
    env.DB.prepare("DELETE FROM member_preferences"),
    env.DB.prepare("DELETE FROM member_sources"),
    env.DB.prepare("DELETE FROM member_quests"),
    env.DB.prepare("DELETE FROM community_members"),
  ]);
});

describe("OAuth 2.0 / OIDC routes", () => {
  it("lists configured status for all 15 providers and routes parameterized paths", async () => {
    const emptyEnv = { ...env, OAUTH_STATE_SECRET: undefined, PASSWORD_PEPPER: undefined };
    const res = await handleProviders(new Request(`${ORIGIN}/api/auth/oauth/providers`), emptyEnv);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { providers: Record<string, boolean> };
    expect(Object.keys(body.providers).sort()).toEqual([...OAUTH_PROVIDER_IDS].sort());
    for (const id of OAUTH_PROVIDER_IDS) {
      expect(body.providers[id]).toBe(false);
    }

    expect(findRoute("/api/auth/oauth/huggingface/start")?.methods).toEqual(["GET"]);
    expect(findRoute("/api/auth/oauth/apple/callback")?.methods).toEqual(["GET", "POST"]);
    expect(findRoute("/api/auth/oauth/github/callback")?.methods).toEqual(["GET"]);
    expect(findRoute("/api/auth/oauth/bluesky/client-metadata.json")?.methods).toEqual(["GET"]);
    expect(findRoute("/api/auth/oauth/x/start")).toBeUndefined();
    expect(findRoute("/api/auth/oauth/unknown-provider/start")).toBeUndefined();

    // Bluesky ATProto OAuth is active with only OAUTH_STATE_SECRET (no vendor secrets).
    const bskyOnlyEnv = { ...emptyEnv, OAUTH_STATE_SECRET: STATE_SECRET };
    const bskyProvidersRes = await handleProviders(
      new Request(`${ORIGIN}/api/auth/oauth/providers`),
      bskyOnlyEnv,
    );
    const bskyProvidersBody = (await bskyProvidersRes.json()) as { providers: Record<string, boolean> };
    expect(bskyProvidersBody.providers.bluesky).toBe(true);
    expect(bskyProvidersBody.providers.x).toBeUndefined();

    const metaRes = await handleBlueskyClientMetadata(
      new Request(`${ORIGIN}/api/auth/oauth/bluesky/client-metadata.json`),
    );
    expect(metaRes.status).toBe(200);
    expect(metaRes.headers.get("Cache-Control")).toBe("public, max-age=300");
    const meta = (await metaRes.json()) as Record<string, unknown>;
    expect(meta.client_id).toBe(`${ORIGIN}/api/auth/oauth/bluesky/client-metadata.json`);
    expect(meta.redirect_uris).toEqual([`${ORIGIN}/api/auth/oauth/bluesky/callback`]);
    expect(meta.scope).toBe("atproto");
    expect(meta.token_endpoint_auth_method).toBe("none");
    expect(meta.dpop_bound_access_tokens).toBe(true);
  });

  it("redirects cleanly when unconfigured or when intent=link lacks a session", async () => {
    const emptyEnv = { ...env, OAUTH_STATE_SECRET: undefined, PASSWORD_PEPPER: undefined };
    const unconf = await startOAuth("huggingface", emptyEnv);
    expect(unconf.res.status).toBe(303);
    expect(unconf.location).toBe("/login/?oauth_error=provider_unavailable&provider=huggingface");

    const linkUnauth = await startOAuth("github", testEnv(), "?intent=link");
    expect(linkUnauth.res.status).toBe(303);
    expect(linkUnauth.location).toBe("/login/?oauth_error=session_required&provider=github");
  });

  it("completes Hugging Face, GitHub, CivitAI, Claude, Google, Microsoft, GitLab, LinkedIn, Slack, and Discord verified sign-in", async () => {
    const e = testEnv();
    const cases: Array<{
      provider: OAuthProviderId;
      email: string;
      sub: string;
      aiClient?: string;
      setup: (nonce: string) => void | Promise<void>;
    }> = [
      {
        provider: "huggingface",
        email: "hf-user@example.org",
        sub: "hf-123",
        setup: () => {
          server.use(
            http.post("https://huggingface.co/oauth/token", () =>
              HttpResponse.json({ access_token: "hf-tok-secret" }),
            ),
            http.get("https://huggingface.co/oauth/userinfo", () =>
              HttpResponse.json({
                sub: "hf-123",
                preferred_username: "hf_builder",
                name: "HF Builder",
                email: "hf-user@example.org",
                email_verified: true,
              }),
            ),
          );
        },
      },
      {
        provider: "github",
        email: "gh-user@example.org",
        sub: "424242",
        aiClient: "zed",
        setup: () => {
          server.use(
            http.post("https://github.com/login/oauth/access_token", () =>
              HttpResponse.json({ access_token: "gh-tok-secret" }),
            ),
            http.get("https://api.github.com/user", () =>
              HttpResponse.json({ id: 424242, login: "co-coder", name: "CO Coder" }),
            ),
            http.get("https://api.github.com/user/emails", () =>
              HttpResponse.json([
                { email: "secondary@example.org", primary: false, verified: true },
                { email: "gh-user@example.org", primary: true, verified: true },
              ]),
            ),
          );
        },
      },
      {
        provider: "civitai",
        email: "civitai-user@example.org",
        sub: "civ-99",
        setup: () => {
          server.use(
            http.post("https://auth.civitai.com/api/auth/oauth/token", async ({ request }) => {
              const text = await request.text();
              expect(text).toContain("code_verifier=");
              return HttpResponse.json({ access_token: "civ-tok" });
            }),
            http.get("https://auth.civitai.com/api/auth/oauth/userinfo", () =>
              HttpResponse.json({
                sub: "civ-99",
                username: "lora_maker",
                email: "civitai-user@example.org",
                email_verified: true,
              }),
            ),
          );
        },
      },
      {
        provider: "claude",
        email: "claude-user@example.org",
        sub: "anthropic-pairwise-1",
        aiClient: "claude",
        setup: () => {
          server.use(
            http.post("https://auth.claude.com/v1/oauth/token", async ({ request }) => {
              const text = await request.text();
              expect(text).toContain("client_secret=claude-secret");
              return HttpResponse.json({ access_token: "cl-tok" });
            }),
            http.get("https://auth.claude.com/v1/oauth/userinfo", () =>
              HttpResponse.json({
                sub: "anthropic-pairwise-1",
                email: "claude-user@example.org",
                email_verified: true,
                name: "Claude Builder",
              }),
            ),
          );
        },
      },
      {
        provider: "google",
        email: "google-user@example.org",
        sub: "g-101",
        aiClient: "antigravity",
        setup: () => {
          server.use(
            http.post("https://oauth2.googleapis.com/token", () =>
              HttpResponse.json({ access_token: "g-tok" }),
            ),
            http.get("https://openidconnect.googleapis.com/v1/userinfo", () =>
              HttpResponse.json({
                sub: "g-101",
                email: "google-user@example.org",
                email_verified: true,
                name: "Google Dev",
              }),
            ),
          );
        },
      },
      {
        provider: "microsoft",
        email: "ms-user@example.org",
        sub: "ms-202",
        aiClient: "m365-copilot",
        setup: async (nonce: string) => {
          const { jwks, signJwt } = await generateTestRsaJwtSigner("ms-kid-1");
          const idToken = await signJwt({
            iss: "https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0",
            tid: "9188040d-6c67-4c5b-b112-36a304b66dad",
            aud: "ms-id",
            sub: "ms-oidc-202",
            nonce,
            email: "ms-user@example.org",
            xms_edov: true,
            exp: Math.floor(Date.now() / 1000) + 600,
          });
          server.use(
            http.post("https://login.microsoftonline.com/common/oauth2/v2.0/token", () =>
              HttpResponse.json({ access_token: "ms-tok", id_token: idToken }),
            ),
            http.get("https://login.microsoftonline.com/common/discovery/v2.0/keys", () =>
              HttpResponse.json(jwks),
            ),
            http.get("https://graph.microsoft.com/v1.0/me", () =>
              HttpResponse.json({
                id: "ms-202",
                displayName: "MS Dev",
                mail: "ms-user@example.org",
                userPrincipalName: "ms-user@example.org",
              }),
            ),
          );
        },
      },
      {
        provider: "discord",
        email: "discord-user@example.org",
        sub: "disc-303",
        setup: () => {
          server.use(
            http.post("https://discord.com/api/oauth2/token", () =>
              HttpResponse.json({ access_token: "d-tok" }),
            ),
            http.get("https://discord.com/api/users/@me", () =>
              HttpResponse.json({
                id: "disc-303",
                username: "builder_d",
                email: "discord-user@example.org",
                verified: true,
              }),
            ),
          );
        },
      },
      {
        provider: "gitlab",
        email: "gitlab-user@example.org",
        sub: "gl-404",
        setup: () => {
          server.use(
            http.post("https://gitlab.com/oauth/token", () =>
              HttpResponse.json({ access_token: "gl-tok" }),
            ),
            http.get("https://gitlab.com/oauth/userinfo", () =>
              HttpResponse.json({
                sub: "gl-404",
                email: "gitlab-user@example.org",
                email_verified: true,
                preferred_username: "gl_dev",
              }),
            ),
          );
        },
      },
      {
        provider: "linkedin",
        email: "li-user@example.org",
        sub: "li-505",
        setup: () => {
          server.use(
            http.post("https://www.linkedin.com/oauth/v2/accessToken", () =>
              HttpResponse.json({ access_token: "li-tok" }),
            ),
            http.get("https://api.linkedin.com/v2/userinfo", () =>
              HttpResponse.json({
                sub: "li-505",
                email: "li-user@example.org",
                email_verified: true,
                name: "LinkedIn Founder",
              }),
            ),
          );
        },
      },
      {
        provider: "slack",
        email: "slack-user@example.org",
        sub: "sl-606",
        setup: () => {
          server.use(
            http.post("https://slack.com/api/openid.connect.token", () =>
              HttpResponse.json({ ok: true, access_token: "sl-tok" }),
            ),
            http.get("https://slack.com/api/openid.connect.userInfo", () =>
              HttpResponse.json({
                sub: "sl-606",
                email: "slack-user@example.org",
                email_verified: true,
                name: "Slack Member",
              }),
            ),
          );
        },
      },
    ];

    for (const c of cases) {
      const start = await startOAuth(c.provider, e, c.aiClient ? `?client=${c.aiClient}` : "");
      expect(start.res.status, c.provider).toBe(302);
      expect(start.stateCookie, c.provider).toBeTruthy();
      const state = start.authUrl!.searchParams.get("state")!;
      const nonce = start.authUrl!.searchParams.get("nonce") ?? "";
      await c.setup(nonce);
      if (c.provider === "civitai") {
        expect(start.authUrl!.searchParams.get("scope")).toBe("UserRead");
        expect(start.authUrl!.searchParams.get("code_challenge_method")).toBe("S256");
      }

      const cbReq = new Request(
        `${ORIGIN}/api/auth/oauth/${c.provider}/callback?code=auth-code&state=${encodeURIComponent(state)}`,
        {
          headers: {
            "CF-Connecting-IP": nextIp(),
            Cookie: start.stateCookie!,
          },
        },
      );
      const cbRes = await runWithCtx((ctx) => handleCallback(c.provider, cbReq, e, ctx));
      expect(cbRes.status, c.provider).toBe(303);
      const loc = cbRes.headers.get("Location") ?? "";
      expect(loc, c.provider).toContain("/account/?welcome=oauth");
      if (c.aiClient) expect(loc, c.provider).toContain(`ai_client=${c.aiClient}`);
      expect(extractCookiePair(cbRes, SESSION_COOKIE_NAME), c.provider).toBeTruthy();
      expect(extractCookiePair(cbRes, LOGGED_IN_COOKIE_NAME), c.provider).toBe(`${LOGGED_IN_COOKIE_NAME}=1`);

      const row = await env.DB.prepare(
        "SELECT provider, provider_subject, ai_client_id FROM member_oauth_identities WHERE provider = ? AND provider_subject = ?",
      )
        .bind(c.provider, c.sub)
        .first<{ provider: string; provider_subject: string; ai_client_id: string | null }>();
      expect(row, c.provider).toEqual({
        provider: c.provider,
        provider_subject: c.sub,
        ai_client_id: c.aiClient ?? null,
      });
    }
  });

  it("handles Apple form_post callback with SameSite=None, ES256 client_secret, and verified RS256 id_token", async () => {
    const appleKey = await generateTestApplePkcs8();
    const { jwks, signJwt } = await generateTestRsaJwtSigner("apple-kid-1");
    const e = testEnv({
      APPLE_CLIENT_ID: "org.coloradostartups.web",
      APPLE_TEAM_ID: "TEAM123456",
      APPLE_KEY_ID: "KEY1234567",
      APPLE_PRIVATE_KEY: appleKey,
    });

    const start = await startOAuth("apple", e, "?intent=login");
    expect(start.res.status).toBe(302);
    expect(start.authUrl!.searchParams.get("response_mode")).toBe("form_post");
    expect(start.rawCookies.some((c) => c.includes("SameSite=None"))).toBe(true);
    const state = start.authUrl!.searchParams.get("state")!;
    const nonce = start.authUrl!.searchParams.get("nonce")!;

    const idToken = await signJwt({
      iss: "https://appleid.apple.com",
      aud: "org.coloradostartups.web",
      sub: "apple-sub-001",
      nonce,
      email: "apple-user@example.org",
      email_verified: "true",
      exp: Math.floor(Date.now() / 1000) + 600,
    });

    server.use(
      http.post("https://appleid.apple.com/auth/token", async ({ request }) => {
        const text = await request.text();
        const params = new URLSearchParams(text);
        const clientSecret = params.get("client_secret") ?? "";
        expect(clientSecret.split(".")).toHaveLength(3);
        return HttpResponse.json({ access_token: "apple-tok", id_token: idToken });
      }),
      http.get("https://appleid.apple.com/auth/keys", () => HttpResponse.json(jwks)),
    );

    const formBody = new URLSearchParams({
      code: "apple-code",
      state,
      user: JSON.stringify({ name: { firstName: "Ada", lastName: "Lovelace" } }),
    });
    const cbReq = new Request(`${ORIGIN}/api/auth/oauth/apple/callback`, {
      method: "POST",
      headers: {
        "CF-Connecting-IP": nextIp(),
        Origin: "https://appleid.apple.com",
        "Content-Type": "application/x-www-form-urlencoded",
        Cookie: start.stateCookie!,
      },
      body: formBody.toString(),
    });
    const cbRes = await runWithCtx((ctx) => handleCallback("apple", cbReq, e, ctx));
    expect(cbRes.status).toBe(303);
    expect(cbRes.headers.get("Location")).toBe("/account/?welcome=oauth&provider=apple");

    const member = await env.DB.prepare(
      "SELECT display_name, email FROM community_members WHERE email = 'apple-user@example.org'",
    ).first<{ display_name: string; email: string }>();
    expect(member).toEqual({ display_name: "Ada Lovelace", email: "apple-user@example.org" });
  });

  it("verifies ChatGPT OIDC id_token via JWKS", async () => {
    const { jwks, signJwt } = await generateTestRsaJwtSigner("oai-kid-1");
    const e = testEnv();
    const start = await startOAuth("chatgpt", e, "?client=chatgpt");
    const state = start.authUrl!.searchParams.get("state")!;
    const nonce = start.authUrl!.searchParams.get("nonce")!;

    const idToken = await signJwt({
      iss: "https://auth.openai.com",
      aud: "oaiapp_test",
      sub: "openai-sub-9",
      nonce,
      email: "chatgpt-user@example.org",
      email_verified: true,
      name: "ChatGPT User",
      exp: Math.floor(Date.now() / 1000) + 600,
    });

    server.use(
      http.post("https://auth.openai.com/api/accounts/oauth/token", () =>
        HttpResponse.json({ access_token: "oai-tok", id_token: idToken }),
      ),
      http.get("https://auth.openai.com/.well-known/jwks.json", () => HttpResponse.json(jwks)),
    );

    const cbReq = new Request(
      `${ORIGIN}/api/auth/oauth/chatgpt/callback?code=oai-code&state=${encodeURIComponent(state)}`,
      { headers: { "CF-Connecting-IP": nextIp(), Cookie: start.stateCookie! } },
    );
    const cbRes = await runWithCtx((ctx) => handleCallback("chatgpt", cbReq, e, ctx));
    expect(cbRes.status).toBe(303);
    expect(cbRes.headers.get("Location")).toBe("/account/?welcome=oauth&provider=chatgpt&ai_client=openai");
  });

  it("routes email-less (Bluesky, Kaggle, ORCID) and unverified (Discord) providers to oauth-complete and handles completion + conflict", async () => {
    const e = testEnv();
    let parAttempts = 0;
    let tokenAttempts = 0;
    let capturedState = "";

    // Test Bluesky ATProto PAR (with use_dpop_nonce retry) -> callback iss check -> token exchange -> pending -> POST /complete -> 201
    server.use(
      http.post("https://bsky.social/oauth/par", async ({ request }) => {
        parAttempts++;
        const raw = await request.text();
        const params = new URLSearchParams(raw);
        capturedState = params.get("state") ?? "";
        if (parAttempts === 1) {
          return HttpResponse.json(
            { error: "use_dpop_nonce" },
            { status: 400, headers: { "DPoP-Nonce": "par-nonce-1" } },
          );
        }
        expect(request.headers.get("DPoP")).toBeTruthy();
        return HttpResponse.json(
          { request_uri: "urn:ietf:params:oauth:request_uri:bsky-test-1" },
          { status: 201, headers: { "DPoP-Nonce": "par-nonce-2" } },
        );
      }),
      http.post("https://bsky.social/oauth/token", ({ request }) => {
        tokenAttempts++;
        expect(request.headers.get("DPoP")).toBeTruthy();
        if (tokenAttempts === 1) {
          return HttpResponse.json(
            { error: "use_dpop_nonce" },
            { status: 400, headers: { "DPoP-Nonce": "tok-nonce-1" } },
          );
        }
        return HttpResponse.json({ sub: "did:plc:bsky777" });
      }),
      http.get("https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile", () =>
        HttpResponse.json({ handle: "builder.bsky.social", displayName: "Bluesky Builder" }),
      ),
      http.post("https://api.resend.com/emails", () => HttpResponse.json({ id: "email-test-1" })),
    );
    const bskyStart = await startOAuth("bluesky", e, "?client=grok-build");
    expect(bskyStart.res.status).toBe(302);
    expect(bskyStart.authUrl?.origin).toBe("https://bsky.social");
    expect(bskyStart.authUrl?.searchParams.get("request_uri")).toBe(
      "urn:ietf:params:oauth:request_uri:bsky-test-1",
    );
    expect(parAttempts).toBe(2);

    // Reject missing or wrong iss on Bluesky callback.
    const badIssCb = await runWithCtx((ctx) =>
      handleCallback(
        "bluesky",
        new Request(
          `${ORIGIN}/api/auth/oauth/bluesky/callback?code=bc&state=${encodeURIComponent(capturedState)}&iss=https://evil.example`,
          { headers: { "CF-Connecting-IP": nextIp(), Cookie: bskyStart.stateCookie! } },
        ),
        e,
        ctx,
      ),
    );
    expect(badIssCb.status).toBe(303);
    expect(badIssCb.headers.get("Location")).toBe("/login/?oauth_error=state_invalid&provider=bluesky");

    const bskyCb = await runWithCtx((ctx) =>
      handleCallback(
        "bluesky",
        new Request(
          `${ORIGIN}/api/auth/oauth/bluesky/callback?code=bc&state=${encodeURIComponent(capturedState)}&iss=${encodeURIComponent("https://bsky.social")}`,
          { headers: { "CF-Connecting-IP": nextIp(), Cookie: bskyStart.stateCookie! } },
        ),
        e,
        ctx,
      ),
    );
    expect(tokenAttempts).toBe(2);
    expect(bskyCb.status).toBe(303);
    expect(bskyCb.headers.get("Location")).toBe("/login/?mode=oauth-complete&provider=bluesky");
    const pendingCookie = extractCookiePair(bskyCb, OAUTH_PENDING_COOKIE);
    expect(pendingCookie).toBeTruthy();

    const completeRes = await runWithCtx((ctx) =>
      handleComplete(
        new Request(`${ORIGIN}/api/auth/oauth/complete`, {
          method: "POST",
          headers: {
            "CF-Connecting-IP": nextIp(),
            Origin: ORIGIN,
            "Content-Type": "application/json",
            Cookie: pendingCookie!,
          },
          body: JSON.stringify({
            email: "bsky-new@example.org",
            consent_code_of_conduct: true,
            consent_terms: true,
            consent_privacy: true,
          }),
        }),
        e,
        ctx,
      ),
    );
    expect(completeRes.status).toBe(201);
    const completeJson = (await completeRes.json()) as { ok: boolean; ai_client?: string };
    expect(completeJson.ok).toBe(true);
    expect(completeJson.ai_client).toBe("grok");

    // Kaggle, ORCID, and unverified Discord all redirect to oauth-complete.
    server.use(
      http.post("https://www.kaggle.com/api/v1/oauth2/token", () =>
        HttpResponse.json({ access_token: "KGAT_x", user_id: 55, username: "kaggler" }),
      ),
      http.post("https://orcid.org/oauth/token", () =>
        HttpResponse.json({ access_token: "orc-tok", orcid: "0000-0002-1825-0097", name: "Dr. AI" }),
      ),
      http.get("https://orcid.org/oauth/userinfo", () =>
        HttpResponse.json({ sub: "0000-0002-1825-0097", name: "Dr. AI" }),
      ),
      http.post("https://discord.com/api/oauth2/token", () =>
        HttpResponse.json({ access_token: "d-unver" }),
      ),
      http.get("https://discord.com/api/users/@me", () =>
        HttpResponse.json({ id: "disc-unver", username: "unver", email: "unver@example.org", verified: false }),
      ),
    );

    for (const p of ["kaggle", "orcid", "discord"] as const) {
      const s = await startOAuth(p, e);
      const st = s.authUrl!.searchParams.get("state")!;
      const cb = await runWithCtx((ctx) =>
        handleCallback(
          p,
          new Request(`${ORIGIN}/api/auth/oauth/${p}/callback?code=c1&state=${encodeURIComponent(st)}`, {
            headers: { "CF-Connecting-IP": nextIp(), Cookie: s.stateCookie! },
          }),
          e,
          ctx,
        ),
      );
      expect(cb.status, p).toBe(303);
      expect(cb.headers.get("Location"), p).toBe(`/login/?mode=oauth-complete&provider=${p}`);
    }

    // Microsoft multi-tenant token without MSA tid or xms_edov=true also routes to oauth-complete.
    const { jwks: msJwks, signJwt: signMsJwt } = await generateTestRsaJwtSigner("ms-unver-kid");
    const msStart = await startOAuth("microsoft", e, "?client=copilot");
    const msState = msStart.authUrl!.searchParams.get("state")!;
    const msNonce = msStart.authUrl!.searchParams.get("nonce")!;
    const msUnverIdToken = await signMsJwt({
      iss: "https://login.microsoftonline.com/untrusted-tenant-id/v2.0",
      tid: "untrusted-tenant-id",
      aud: "ms-id",
      sub: "ms-unver-sub",
      nonce: msNonce,
      email: "spoofed@example.org",
      xms_edov: false,
      exp: Math.floor(Date.now() / 1000) + 600,
    });
    server.use(
      http.post("https://login.microsoftonline.com/common/oauth2/v2.0/token", () =>
        HttpResponse.json({ access_token: "ms-unver-tok", id_token: msUnverIdToken }),
      ),
      http.get("https://login.microsoftonline.com/common/discovery/v2.0/keys", () =>
        HttpResponse.json(msJwks),
      ),
      http.get("https://graph.microsoft.com/v1.0/me", () =>
        HttpResponse.json({ id: "ms-unver-1", mail: "spoofed@example.org" }),
      ),
    );
    const msCb = await runWithCtx((ctx) =>
      handleCallback(
        "microsoft",
        new Request(`${ORIGIN}/api/auth/oauth/microsoft/callback?code=ms-c&state=${encodeURIComponent(msState)}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: msStart.stateCookie! },
        }),
        e,
        ctx,
      ),
    );
    expect(msCb.status).toBe(303);
    expect(msCb.headers.get("Location")).toBe("/login/?mode=oauth-complete&provider=microsoft");

    // Microsoft nOAuth defense: Graph mail/UPN mismatch with id_token claims.email
    // must never treat the spoofed Graph address as verified.
    const msMismatchStart = await startOAuth("microsoft", e, "?client=copilot");
    const msMismatchState = msMismatchStart.authUrl!.searchParams.get("state")!;
    const msMismatchNonce = msMismatchStart.authUrl!.searchParams.get("nonce")!;
    const msMismatchIdToken = await signMsJwt({
      iss: "https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0",
      tid: "9188040d-6c67-4c5b-b112-36a304b66dad",
      aud: "ms-id",
      sub: "ms-mismatch-sub",
      nonce: msMismatchNonce,
      xms_edov: true,
      exp: Math.floor(Date.now() / 1000) + 600,
    });
    server.use(
      http.post("https://login.microsoftonline.com/common/oauth2/v2.0/token", () =>
        HttpResponse.json({ access_token: "ms-mismatch-tok", id_token: msMismatchIdToken }),
      ),
      http.get("https://login.microsoftonline.com/common/discovery/v2.0/keys", () =>
        HttpResponse.json(msJwks),
      ),
      http.get("https://graph.microsoft.com/v1.0/me", () =>
        HttpResponse.json({ id: "ms-mismatch-1", mail: "victim-spoof@example.org", userPrincipalName: "victim-spoof@example.org" }),
      ),
    );
    const msMismatchCb = await runWithCtx((ctx) =>
      handleCallback(
        "microsoft",
        new Request(`${ORIGIN}/api/auth/oauth/microsoft/callback?code=ms-m&state=${encodeURIComponent(msMismatchState)}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: msMismatchStart.stateCookie! },
        }),
        e,
        ctx,
      ),
    );
    expect(msMismatchCb.status).toBe(303);
    expect(msMismatchCb.headers.get("Location")).toBe("/login/?mode=oauth-complete&provider=microsoft");

    // CivitAI missing email_verified fails closed to oauth-complete.
    server.use(
      http.post("https://auth.civitai.com/api/auth/oauth/token", () =>
        HttpResponse.json({ access_token: "civ-unver-tok" }),
      ),
      http.get("https://auth.civitai.com/api/auth/oauth/userinfo", () =>
        HttpResponse.json({ sub: "civ-unver", username: "civ_unver", email: "civ-unver@example.org" }),
      ),
    );
    const civStart = await startOAuth("civitai", e);
    const civState = civStart.authUrl!.searchParams.get("state")!;
    const civCb = await runWithCtx((ctx) =>
      handleCallback(
        "civitai",
        new Request(`${ORIGIN}/api/auth/oauth/civitai/callback?code=civ-c&state=${encodeURIComponent(civState)}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: civStart.stateCookie! },
        }),
        e,
        ctx,
      ),
    );
    expect(civCb.status).toBe(303);
    expect(civCb.headers.get("Location")).toBe("/login/?mode=oauth-complete&provider=civitai");
  });

  it("blocks state tampering, pre-hijacking of unverified password accounts, and lockout on unlink", async () => {
    const e = testEnv();

    // Tampered state rejected.
    const badStart = await startOAuth("github", e);
    const badCb = await runWithCtx((ctx) =>
      handleCallback(
        "github",
        new Request(`${ORIGIN}/api/auth/oauth/github/callback?code=c&state=tampered`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: badStart.stateCookie! },
        }),
        e,
        ctx,
      ),
    );
    expect(badCb.status).toBe(303);
    expect(badCb.headers.get("Location")).toBe("/login/?oauth_error=state_invalid&provider=github");

    // Pre-existing unverified password account cannot be silently hijacked.
    const pwHash = await hashPassword("Password12345!", PEPPER);
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO community_members (id, email, password_hash, email_verified_at, resend_sync_status, created_at, updated_at) VALUES (?, ?, ?, NULL, 'pending', ?, ?)",
    )
      .bind("victim-id", "victim@example.org", pwHash, nowIso, nowIso)
      .run();

    server.use(
      http.post("https://huggingface.co/oauth/token", () => HttpResponse.json({ access_token: "hf-t" })),
      http.get("https://huggingface.co/oauth/userinfo", () =>
        HttpResponse.json({
          sub: "attacker-sub",
          email: "victim@example.org",
          email_verified: true,
        }),
      ),
    );
    const hijackStart = await startOAuth("huggingface", e);
    const hijackState = hijackStart.authUrl!.searchParams.get("state")!;
    const hijackCb = await runWithCtx((ctx) =>
      handleCallback(
        "huggingface",
        new Request(`${ORIGIN}/api/auth/oauth/huggingface/callback?code=c&state=${encodeURIComponent(hijackState)}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: hijackStart.stateCookie! },
        }),
        e,
        ctx,
      ),
    );
    expect(hijackCb.status).toBe(303);
    expect(hijackCb.headers.get("Location")).toBe("/login/?oauth_error=verify_existing_account&provider=huggingface");

    // Unverified passwordless account with an existing OAuth link (e.g., oauth-complete) also blocks silent auto-linking.
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO community_members (id, email, password_hash, email_verified_at, resend_sync_status, created_at, updated_at) VALUES (?, ?, NULL, NULL, 'pending', ?, ?)",
      ).bind("unver-oauth-id", "unver-oauth@example.org", nowIso, nowIso),
      env.DB.prepare(
        "INSERT INTO member_oauth_identities (id, member_id, provider, provider_subject, email_verified, created_at, updated_at) VALUES (?, ?, 'orcid', '0000-0000-0000-0001', 0, ?, ?)",
      ).bind("unver-oauth-link-id", "unver-oauth-id", nowIso, nowIso),
    ]);
    server.use(
      http.post("https://huggingface.co/oauth/token", () => HttpResponse.json({ access_token: "hf-t2" })),
      http.get("https://huggingface.co/oauth/userinfo", () =>
        HttpResponse.json({
          sub: "attacker-sub-2",
          email: "unver-oauth@example.org",
          email_verified: true,
        }),
      ),
    );
    const hijack2Start = await startOAuth("huggingface", e);
    const hijack2State = hijack2Start.authUrl!.searchParams.get("state")!;
    const hijack2Cb = await runWithCtx((ctx) =>
      handleCallback(
        "huggingface",
        new Request(`${ORIGIN}/api/auth/oauth/huggingface/callback?code=c2&state=${encodeURIComponent(hijack2State)}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: hijack2Start.stateCookie! },
        }),
        e,
        ctx,
      ),
    );
    expect(hijack2Cb.status).toBe(303);
    expect(hijack2Cb.headers.get("Location")).toBe("/login/?oauth_error=verify_existing_account&provider=huggingface");

    // Unverified passwordless account with an active session also blocks silent auto-linking.
    await env.DB.prepare(
      "INSERT INTO community_members (id, email, password_hash, email_verified_at, resend_sync_status, created_at, updated_at) VALUES (?, ?, NULL, NULL, 'pending', ?, ?)",
    )
      .bind("unver-session-id", "unver-session@example.org", nowIso, nowIso)
      .run();
    await createMemberSession(env.DB, "unver-session-id");
    server.use(
      http.post("https://huggingface.co/oauth/token", () => HttpResponse.json({ access_token: "hf-t3" })),
      http.get("https://huggingface.co/oauth/userinfo", () =>
        HttpResponse.json({
          sub: "attacker-sub-3",
          email: "unver-session@example.org",
          email_verified: true,
        }),
      ),
    );
    const hijack3Start = await startOAuth("huggingface", e);
    const hijack3State = hijack3Start.authUrl!.searchParams.get("state")!;
    const hijack3Cb = await runWithCtx((ctx) =>
      handleCallback(
        "huggingface",
        new Request(`${ORIGIN}/api/auth/oauth/huggingface/callback?code=c3&state=${encodeURIComponent(hijack3State)}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: hijack3Start.stateCookie! },
        }),
        e,
        ctx,
      ),
    );
    expect(hijack3Cb.status).toBe(303);
    expect(hijack3Cb.headers.get("Location")).toBe("/login/?oauth_error=verify_existing_account&provider=huggingface");
    expect(
      await env.DB.prepare("SELECT email_verified_at FROM community_members WHERE id = 'victim-id'").first(),
    ).toEqual({ email_verified_at: null });
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS cnt FROM member_oauth_identities WHERE member_id = 'victim-id'").first(),
    ).toEqual({ cnt: 0 });
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS cnt FROM member_oauth_identities WHERE member_id = 'unver-oauth-id'").first(),
    ).toEqual({ cnt: 1 });
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS cnt FROM member_oauth_identities WHERE member_id = 'unver-session-id'").first(),
    ).toEqual({ cnt: 0 });

    // Unverified passwordless account with a passkey also blocks silent auto-linking.
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO community_members (id, email, password_hash, email_verified_at, resend_sync_status, created_at, updated_at) VALUES (?, ?, NULL, NULL, 'pending', ?, ?)",
      ).bind("unver-passkey-id", "unver-passkey@example.org", nowIso, nowIso),
      env.DB.prepare(
        "INSERT INTO member_passkeys (credential_id, member_id, cose_alg, public_key_cose, created_at, updated_at) VALUES (?, ?, -7, 'cose-pub', ?, ?)",
      ).bind("pk-cred-1", "unver-passkey-id", nowIso, nowIso),
    ]);
    server.use(
      http.post("https://huggingface.co/oauth/token", () => HttpResponse.json({ access_token: "hf-t4" })),
      http.get("https://huggingface.co/oauth/userinfo", () =>
        HttpResponse.json({ sub: "attacker-sub-4", email: "unver-passkey@example.org", email_verified: true }),
      ),
    );
    const hijack4Start = await startOAuth("huggingface", e);
    const hijack4State = hijack4Start.authUrl!.searchParams.get("state")!;
    const hijack4Cb = await runWithCtx((ctx) =>
      handleCallback(
        "huggingface",
        new Request(`${ORIGIN}/api/auth/oauth/huggingface/callback?code=c4&state=${encodeURIComponent(hijack4State)}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: hijack4Start.stateCookie! },
        }),
        e,
        ctx,
      ),
    );
    expect(hijack4Cb.status).toBe(303);
    expect(hijack4Cb.headers.get("Location")).toBe("/login/?oauth_error=verify_existing_account&provider=huggingface");
    expect(
      await env.DB.prepare("SELECT email_verified_at FROM community_members WHERE id = 'unver-passkey-id'").first(),
    ).toEqual({ email_verified_at: null });
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS cnt FROM member_oauth_identities WHERE member_id = 'unver-passkey-id'").first(),
    ).toEqual({ cnt: 0 });

    // Unverified passwordless account with a TOTP factor also blocks silent auto-linking.
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO community_members (id, email, password_hash, email_verified_at, resend_sync_status, created_at, updated_at) VALUES (?, ?, NULL, NULL, 'pending', ?, ?)",
      ).bind("unver-totp-id", "unver-totp@example.org", nowIso, nowIso),
      env.DB.prepare(
        "INSERT INTO member_totp_factors (member_id, encrypted_secret, created_at, updated_at) VALUES (?, 'enc-secret', ?, ?)",
      ).bind("unver-totp-id", nowIso, nowIso),
    ]);
    server.use(
      http.post("https://huggingface.co/oauth/token", () => HttpResponse.json({ access_token: "hf-t5" })),
      http.get("https://huggingface.co/oauth/userinfo", () =>
        HttpResponse.json({ sub: "attacker-sub-5", email: "unver-totp@example.org", email_verified: true }),
      ),
    );
    const hijack5Start = await startOAuth("huggingface", e);
    const hijack5State = hijack5Start.authUrl!.searchParams.get("state")!;
    const hijack5Cb = await runWithCtx((ctx) =>
      handleCallback(
        "huggingface",
        new Request(`${ORIGIN}/api/auth/oauth/huggingface/callback?code=c5&state=${encodeURIComponent(hijack5State)}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: hijack5Start.stateCookie! },
        }),
        e,
        ctx,
      ),
    );
    expect(hijack5Cb.status).toBe(303);
    expect(hijack5Cb.headers.get("Location")).toBe("/login/?oauth_error=verify_existing_account&provider=huggingface");
    expect(
      await env.DB.prepare("SELECT email_verified_at FROM community_members WHERE id = 'unver-totp-id'").first(),
    ).toEqual({ email_verified_at: null });
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS cnt FROM member_oauth_identities WHERE member_id = 'unver-totp-id'").first(),
    ).toEqual({ cnt: 0 });

    // Atomic rollback: if INSERT into member_oauth_identities fails inside the batch
    // (e.g., concurrent UNIQUE collision), community_members and stale auth tokens stay untouched.
    const tokenExpiresIso = new Date(Date.now() + 3600_000).toISOString();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO community_members (id, email, password_hash, display_name, email_verified_at, consent_terms_at, consent_privacy_at, consent_version, resend_sync_status, created_at, updated_at) VALUES (?, ?, NULL, NULL, NULL, NULL, NULL, NULL, 'synced', ?, ?)",
      ).bind("rollback-id", "rollback@example.org", nowIso, nowIso),
      env.DB.prepare(
        "INSERT INTO member_auth_tokens (token_hash, member_id, purpose, expires_at, created_at) VALUES (?, ?, 'magic_login', ?, ?)",
      ).bind("stale-token-hash-rollback", "rollback-id", tokenExpiresIso, nowIso),
    ]);
    await env.DB.prepare(
      "CREATE TRIGGER test_fail_oauth_insert BEFORE INSERT ON member_oauth_identities WHEN NEW.provider_subject = 'rollback-test-sub' BEGIN SELECT RAISE(ABORT, 'UNIQUE constraint failed: member_oauth_identities.provider, member_oauth_identities.provider_subject'); END",
    ).run();
    try {
      server.use(
        http.post("https://huggingface.co/oauth/token", () => HttpResponse.json({ access_token: "hf-rb" })),
        http.get("https://huggingface.co/oauth/userinfo", () =>
          HttpResponse.json({ sub: "rollback-test-sub", email: "rollback@example.org", email_verified: true }),
        ),
      );
      const rbStart = await startOAuth("huggingface", e);
      const rbState = rbStart.authUrl!.searchParams.get("state")!;
      const rbCb = await runWithCtx((ctx) =>
        handleCallback(
          "huggingface",
          new Request(`${ORIGIN}/api/auth/oauth/huggingface/callback?code=c-rb&state=${encodeURIComponent(rbState)}`, {
            headers: { "CF-Connecting-IP": nextIp(), Cookie: rbStart.stateCookie! },
          }),
          e,
          ctx,
        ),
      );
      expect(rbCb.status).toBe(303);
      expect(rbCb.headers.get("Location")).toBe("/login/?oauth_error=exchange_failed&provider=huggingface");
    } finally {
      await env.DB.prepare("DROP TRIGGER IF EXISTS test_fail_oauth_insert").run();
    }
    expect(
      await env.DB.prepare(
        "SELECT email_verified_at, consent_terms_at, consent_privacy_at FROM community_members WHERE id = 'rollback-id'",
      ).first(),
    ).toEqual({ email_verified_at: null, consent_terms_at: null, consent_privacy_at: null });
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS cnt FROM member_auth_tokens WHERE member_id = 'rollback-id'").first(),
    ).toEqual({ cnt: 1 });

    // Credential-less imported historical member (no password, OAuth, passkey, TOTP, or session)
    // can be claimed and verified by a verified-email OAuth provider, clearing stale auth tokens.
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO community_members (id, email, password_hash, display_name, email_verified_at, consent_terms_at, consent_privacy_at, consent_version, resend_sync_status, created_at, updated_at) VALUES (?, ?, NULL, NULL, NULL, NULL, NULL, NULL, 'synced', ?, ?)",
      ).bind("imported-id", "imported@example.org", nowIso, nowIso),
      env.DB.prepare(
        "INSERT INTO member_auth_tokens (token_hash, member_id, purpose, expires_at, created_at) VALUES (?, ?, 'magic_login', ?, ?)",
      ).bind("stale-token-hash-imported", "imported-id", tokenExpiresIso, nowIso),
    ]);
    server.use(
      http.post("https://huggingface.co/oauth/token", () => HttpResponse.json({ access_token: "hf-imp" })),
      http.get("https://huggingface.co/oauth/userinfo", () =>
        HttpResponse.json({
          sub: "imported-hf-sub",
          preferred_username: "importeduser",
          name: "Imported Member",
          email: "imported@example.org",
          email_verified: true,
        }),
      ),
    );
    const impStart = await startOAuth("huggingface", e);
    const impState = impStart.authUrl!.searchParams.get("state")!;
    const impCb = await runWithCtx((ctx) =>
      handleCallback(
        "huggingface",
        new Request(`${ORIGIN}/api/auth/oauth/huggingface/callback?code=c-imp&state=${encodeURIComponent(impState)}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: impStart.stateCookie! },
        }),
        e,
        ctx,
      ),
    );
    expect(impCb.status).toBe(303);
    expect(impCb.headers.get("Location")).toBe("/account/");
    const impCookies = impCb.headers.getSetCookie();
    expect(impCookies.some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`))).toBe(true);
    expect(impCookies.some((c) => c.startsWith(`${LOGGED_IN_COOKIE_NAME}=1`))).toBe(true);

    const impMember = await env.DB.prepare(
      "SELECT display_name, email_verified_at, consent_terms_at, consent_privacy_at, consent_version, last_login_at FROM community_members WHERE id = 'imported-id'",
    ).first<{
      display_name: string | null;
      email_verified_at: string | null;
      consent_terms_at: string | null;
      consent_privacy_at: string | null;
      consent_version: string | null;
      last_login_at: string | null;
    }>();
    expect(impMember?.display_name).toBe("Imported Member");
    expect(impMember?.email_verified_at).toBeTruthy();
    expect(impMember?.consent_terms_at).toBeTruthy();
    expect(impMember?.consent_privacy_at).toBeTruthy();
    expect(impMember?.consent_version).toBeTruthy();
    expect(impMember?.last_login_at).toBeTruthy();

    const impOauth = await env.DB.prepare(
      "SELECT provider, provider_subject, email_verified FROM member_oauth_identities WHERE member_id = 'imported-id'",
    ).first<{ provider: string; provider_subject: string; email_verified: number }>();
    expect(impOauth).toEqual({
      provider: "huggingface",
      provider_subject: "imported-hf-sub",
      email_verified: 1,
    });

    const impTokens = await env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM member_auth_tokens WHERE member_id = 'imported-id'",
    ).first<{ cnt: number }>();
    expect(impTokens?.cnt).toBe(0);

    // Lockout guard on unlink: member with no password, unverified email, and only 1 OAuth identity.
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO community_members (id, email, password_hash, email_verified_at, resend_sync_status, created_at, updated_at) VALUES (?, ?, NULL, NULL, 'pending', ?, ?)",
      ).bind("solo-id", "solo@example.org", nowIso, nowIso),
      env.DB.prepare(
        "INSERT INTO member_oauth_identities (id, member_id, provider, provider_subject, email_verified, created_at, updated_at) VALUES (?, ?, 'bluesky', 'did:plc:solo', 0, ?, ?)",
      ).bind("solo-link-id", "solo-id", nowIso, nowIso),
    ]);
    const session = await createMemberSession(env.DB, "solo-id");
    const cookie = `${SESSION_COOKIE_NAME}=${session.token}`;

    const unlinkBlocked = await handleUnlink(
      new Request(`${ORIGIN}/api/account/oauth/unlink`, {
        method: "POST",
        headers: {
          "CF-Connecting-IP": nextIp(),
          Origin: ORIGIN,
          "Content-Type": "application/json",
          Cookie: cookie,
        },
        body: JSON.stringify({ identity_id: "solo-link-id" }),
      }),
      e,
    );
    expect(unlinkBlocked.status).toBe(409);
    expect(await unlinkBlocked.json()).toEqual({ error: "last_login_method" });

    // Settings exposes linked_providers; export includes oauth_identities without tokens.
    const settingsRes = await handleSettings(
      new Request(`${ORIGIN}/api/account/settings`, { headers: { Cookie: cookie } }),
      e,
    );
    expect(settingsRes.status).toBe(200);
    const settingsData = (await settingsRes.json()) as { linked_providers: Array<{ id: string; provider: string }> };
    expect(settingsData.linked_providers).toHaveLength(1);
    expect(settingsData.linked_providers[0]?.provider).toBe("bluesky");

    const exportRes = await handleExport(
      new Request(`${ORIGIN}/api/account/export`, { headers: { Cookie: cookie } }),
      e,
    );
    expect(exportRes.status).toBe(200);
    const exportText = await exportRes.text();
    expect(exportText).toContain("oauth_identities");
    expect(exportText).not.toContain("access_token");

    // Account deletion cascades member_oauth_identities.
    const delRes = await handleDelete(
      new Request(`${ORIGIN}/api/account/delete`, {
        method: "POST",
        headers: {
          "CF-Connecting-IP": nextIp(),
          Origin: ORIGIN,
          "Content-Type": "application/json",
          Cookie: cookie,
        },
        body: "{}",
      }),
      e,
    );
    expect(delRes.status).toBe(200);
    const leftover = await env.DB.prepare("SELECT COUNT(*) AS count FROM member_oauth_identities WHERE member_id = 'solo-id'").first<{
      count: number;
    }>();
    expect(leftover?.count).toBe(0);
  });

  it("preserves sanitized claim/target/#claims through OAuth direct sign-in and oauth-complete redirects", async () => {
    const e = testEnv();
    server.use(
      http.post("https://github.com/login/oauth/access_token", () =>
        HttpResponse.json({ access_token: "gh-tok-claim" }),
      ),
      http.get("https://api.github.com/user", () =>
        HttpResponse.json({ id: 424242, login: "claim-founder", name: "Claim Founder" }),
      ),
      http.get("https://api.github.com/user/emails", () =>
        HttpResponse.json([{ email: "claim-founder@example.org", primary: true, verified: true }]),
      ),
      http.post("https://orcid.org/oauth/token", () =>
        HttpResponse.json({ access_token: "orcid-tok-claim", orcid: "0000-0001-0002-0003", name: "ORCID Claim" }),
      ),
      http.get("https://orcid.org/oauth/userinfo", () =>
        HttpResponse.json({ sub: "0000-0001-0002-0003", name: "ORCID Claim" }),
      ),
    );

    const ghStart = await startOAuth(
      "github",
      e,
      "?intent=login&tab=claims&claim=economic-development&target=boulder-economic-council",
    );
    const ghState = ghStart.authUrl?.searchParams.get("state") ?? "";
    const ghCb = await runWithCtx((ctx) =>
      handleCallback(
        "github",
        new Request(`${ORIGIN}/api/auth/oauth/github/callback?code=c1&state=${ghState}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: ghStart.stateCookie ?? "" },
        }),
        e,
        ctx,
      ),
    );
    expect(ghCb.headers.get("Location")).toBe(
      "/account/?welcome=oauth&provider=github&claim=economic-development&target=boulder-economic-council#claims",
    );

    const orcidStart = await startOAuth(
      "orcid",
      e,
      "?intent=login&tab=claims&claim=economic-development&target=boulder-economic-council",
    );
    const orcidState = orcidStart.authUrl?.searchParams.get("state") ?? "";
    const orcidCb = await runWithCtx((ctx) =>
      handleCallback(
        "orcid",
        new Request(`${ORIGIN}/api/auth/oauth/orcid/callback?code=c2&state=${orcidState}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: orcidStart.stateCookie ?? "" },
        }),
        e,
        ctx,
      ),
    );
    expect(orcidCb.headers.get("Location")).toBe(
      "/login/?mode=oauth-complete&provider=orcid&tab=claims&claim=economic-development&target=boulder-economic-council",
    );

    const resend = resendHandlers();
    server.use(...resend.handlers);
    const orcidPendingCookie = extractCookiePair(orcidCb, OAUTH_PENDING_COOKIE) ?? "";
    expect(orcidPendingCookie).toBeTruthy();
    const completeRes = await runWithCtx((ctx) =>
      handleComplete(
        new Request(`${ORIGIN}/api/auth/oauth/complete`, {
          method: "POST",
          headers: {
            "CF-Connecting-IP": nextIp(),
            Origin: ORIGIN,
            "Content-Type": "application/json",
            Cookie: orcidPendingCookie,
          },
          body: JSON.stringify({
            email: "orcid-claim-verify@example.org",
            display_name: "ORCID Claim",
            consent_code_of_conduct: true,
            consent_terms: true,
            consent_privacy: true,
          }),
        }),
        e,
        ctx,
      ),
    );
    expect(completeRes.status).toBe(201);
    expect(resend.emails).toHaveLength(1);
    const verifyEmailText = String(resend.emails[0]?.body.text ?? "");
    expect(verifyEmailText).toMatch(/verify=[A-Za-z0-9_-]+/);
    expect(verifyEmailText).toContain("&claim=economic-development&target=boulder-economic-council#claims");
  });

  it("preserves safe same-origin ?next= to /leaderboard/rate/?target=jumpcloud and rejects open redirects", async () => {
    const e = testEnv();
    server.use(
      http.post("https://github.com/login/oauth/access_token", () =>
        HttpResponse.json({ access_token: "gh-tok-next" }),
      ),
      http.get("https://api.github.com/user", () =>
        HttpResponse.json({ id: 515151, login: "next-rater", name: "Next Rater" }),
      ),
      http.get("https://api.github.com/user/emails", () =>
        HttpResponse.json([{ email: "next-rater@example.org", primary: true, verified: true }]),
      ),
    );

    const nextTarget = "/leaderboard/rate/?target=jumpcloud";
    const ghStart = await startOAuth("github", e, `?intent=login&next=${encodeURIComponent(nextTarget)}`);
    const ghState = ghStart.authUrl?.searchParams.get("state") ?? "";
    const ghCb = await runWithCtx((ctx) =>
      handleCallback(
        "github",
        new Request(`${ORIGIN}/api/auth/oauth/github/callback?code=c-next&state=${ghState}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: ghStart.stateCookie ?? "" },
        }),
        e,
        ctx,
      ),
    );
    expect(ghCb.headers.get("Location")).toBe(nextTarget);

    // Malicious open redirect is dropped and falls back to /account/.
    const evilStart = await startOAuth("github", e, "?intent=login&next=https://evil.test/phish");
    const evilState = evilStart.authUrl?.searchParams.get("state") ?? "";
    const evilCb = await runWithCtx((ctx) =>
      handleCallback(
        "github",
        new Request(`${ORIGIN}/api/auth/oauth/github/callback?code=c-evil&state=${evilState}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: evilStart.stateCookie ?? "" },
        }),
        e,
        ctx,
      ),
    );
    expect(evilCb.headers.get("Location")).toBe("/account/");

    // Provider without verified email preserves ?next= through oauth-complete and verification email.
    server.use(
      http.post("https://orcid.org/oauth/token", () =>
        HttpResponse.json({ access_token: "orcid-tok-next", orcid: "0000-0001-0002-0004", name: "ORCID Next" }),
      ),
      http.get("https://orcid.org/oauth/userinfo", () =>
        HttpResponse.json({ sub: "0000-0001-0002-0004", name: "ORCID Next" }),
      ),
    );
    const orcidStart = await startOAuth("orcid", e, `?intent=login&next=${encodeURIComponent(nextTarget)}`);
    const orcidState = orcidStart.authUrl?.searchParams.get("state") ?? "";
    const orcidCb = await runWithCtx((ctx) =>
      handleCallback(
        "orcid",
        new Request(`${ORIGIN}/api/auth/oauth/orcid/callback?code=c-onext&state=${orcidState}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: orcidStart.stateCookie ?? "" },
        }),
        e,
        ctx,
      ),
    );
    expect(orcidCb.headers.get("Location")).toBe(
      `/login/?mode=oauth-complete&provider=orcid&next=${encodeURIComponent(nextTarget)}`,
    );

    const resend = resendHandlers();
    server.use(...resend.handlers);
    const orcidPendingCookie = extractCookiePair(orcidCb, OAUTH_PENDING_COOKIE) ?? "";
    const missingCocRes = await runWithCtx((ctx) =>
      handleComplete(
        new Request(`${ORIGIN}/api/auth/oauth/complete`, {
          method: "POST",
          headers: {
            "CF-Connecting-IP": nextIp(),
            Origin: ORIGIN,
            "Content-Type": "application/json",
            Cookie: orcidPendingCookie,
          },
          body: JSON.stringify({
            email: "orcid-next-verify@example.org",
            display_name: "ORCID Next",
            consent_terms: true,
            consent_privacy: true,
          }),
        }),
        e,
        ctx,
      ),
    );
    expect(missingCocRes.status).toBe(400);
    expect(await missingCocRes.json()).toEqual({ error: "invalid" });

    const falseCocRes = await runWithCtx((ctx) =>
      handleComplete(
        new Request(`${ORIGIN}/api/auth/oauth/complete`, {
          method: "POST",
          headers: {
            "CF-Connecting-IP": nextIp(),
            Origin: ORIGIN,
            "Content-Type": "application/json",
            Cookie: orcidPendingCookie,
          },
          body: JSON.stringify({
            email: "orcid-next-verify@example.org",
            display_name: "ORCID Next",
            consent_code_of_conduct: false,
            consent_terms: true,
            consent_privacy: true,
          }),
        }),
        e,
        ctx,
      ),
    );
    expect(falseCocRes.status).toBe(400);
    expect(await falseCocRes.json()).toEqual({ error: "invalid" });

    const completeRes = await runWithCtx((ctx) =>
      handleComplete(
        new Request(`${ORIGIN}/api/auth/oauth/complete`, {
          method: "POST",
          headers: {
            "CF-Connecting-IP": nextIp(),
            Origin: ORIGIN,
            "Content-Type": "application/json",
            Cookie: orcidPendingCookie,
          },
          body: JSON.stringify({
            email: "orcid-next-verify@example.org",
            display_name: "ORCID Next",
            consent_code_of_conduct: true,
            consent_terms: true,
            consent_privacy: true,
          }),
        }),
        e,
        ctx,
      ),
    );
    expect(completeRes.status).toBe(201);
    const completeJson = (await completeRes.json()) as { next?: string };
    expect(completeJson.next).toBe(nextTarget);
    const verifyEmailText = String(resend.emails[0]?.body.text ?? "");
    expect(verifyEmailText).toContain(`next=${encodeURIComponent(nextTarget)}`);
  });

  it("persists ai_client_id on existing identity links and preserves ?ai_client= on /account/ redirects (#551)", async () => {
    const e = testEnv();
    const nowIso = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO community_members (id, email, password_hash, email_verified_at, resend_sync_status, created_at, updated_at) VALUES (?, ?, NULL, ?, 'pending', ?, ?)",
      ).bind("link-ai-id", "link-ai@example.org", nowIso, nowIso, nowIso),
      env.DB.prepare(
        "INSERT INTO member_oauth_identities (id, member_id, provider, provider_subject, email_verified, ai_client_id, created_at, updated_at) VALUES (?, ?, 'github', 'gh-link-ai-1', 1, NULL, ?, ?)",
      ).bind("ident-ai-1", "link-ai-id", nowIso, nowIso),
    ]);

    server.use(
      http.post("https://github.com/login/oauth/access_token", () =>
        HttpResponse.json({ access_token: "gh-tok-ai" }),
      ),
      http.get("https://api.github.com/user", () =>
        HttpResponse.json({ id: "gh-link-ai-1", login: "ai-builder", name: "AI Builder" }),
      ),
      http.get("https://api.github.com/user/emails", () =>
        HttpResponse.json([{ email: "link-ai@example.org", primary: true, verified: true }]),
      ),
    );

    // 1. Existing link with NULL ai_client_id signs in with client=zed and next=/account/#preferences.
    const acctNext = "/account/#preferences";
    const s1 = await startOAuth(
      "github",
      e,
      `?intent=login&client=zed&next=${encodeURIComponent(acctNext)}`,
    );
    const st1 = s1.authUrl?.searchParams.get("state") ?? "";
    const cb1 = await runWithCtx((ctx) =>
      handleCallback(
        "github",
        new Request(`${ORIGIN}/api/auth/oauth/github/callback?code=c1&state=${st1}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: s1.stateCookie ?? "" },
        }),
        e,
        ctx,
      ),
    );
    expect(cb1.headers.get("Location")).toBe("/account/?ai_client=zed#preferences");
    const row1 = await env.DB.prepare(
      "SELECT ai_client_id FROM member_oauth_identities WHERE id = 'ident-ai-1'",
    ).first<{ ai_client_id: string | null }>();
    expect(row1?.ai_client_id).toBe("zed");

    // 2. Subsequent sign-in without ?client= preserves ai_client_id='zed'.
    const s2 = await startOAuth("github", e, "?intent=login");
    const st2 = s2.authUrl?.searchParams.get("state") ?? "";
    await runWithCtx((ctx) =>
      handleCallback(
        "github",
        new Request(`${ORIGIN}/api/auth/oauth/github/callback?code=c2&state=${st2}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: s2.stateCookie ?? "" },
        }),
        e,
        ctx,
      ),
    );
    const row2 = await env.DB.prepare(
      "SELECT ai_client_id FROM member_oauth_identities WHERE id = 'ident-ai-1'",
    ).first<{ ai_client_id: string | null }>();
    expect(row2?.ai_client_id).toBe("zed");

    // 3. Non-/account/ safe return path is returned unchanged even when client=zed.
    const rateNext = "/leaderboard/rate/?target=jumpcloud";
    const s3 = await startOAuth(
      "github",
      e,
      `?intent=login&client=zed&next=${encodeURIComponent(rateNext)}`,
    );
    const st3 = s3.authUrl?.searchParams.get("state") ?? "";
    const cb3 = await runWithCtx((ctx) =>
      handleCallback(
        "github",
        new Request(`${ORIGIN}/api/auth/oauth/github/callback?code=c3&state=${st3}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: s3.stateCookie ?? "" },
        }),
        e,
        ctx,
      ),
    );
    expect(cb3.headers.get("Location")).toBe(rateNext);
  });

  it("auto-completes join_community on verified OAuth signup and does not complete on unverified OAuth completion (#619)", async () => {
    const e = testEnv();
    server.use(
      http.post("https://github.com/login/oauth/access_token", () =>
        HttpResponse.json({ access_token: "gh-q-tok" }),
      ),
      http.get("https://api.github.com/user", () =>
        HttpResponse.json({ id: 999111, login: "q_builder", name: "Quest Builder" }),
      ),
      http.get("https://api.github.com/user/emails", () =>
        HttpResponse.json([{ email: "oauth-quest@example.org", primary: true, verified: true }]),
      ),
    );
    const s = await startOAuth("github", e, "?intent=login");
    const st = s.authUrl?.searchParams.get("state") ?? "";
    const cb = await runWithCtx((ctx) =>
      handleCallback(
        "github",
        new Request(`${ORIGIN}/api/auth/oauth/github/callback?code=c-q&state=${st}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: s.stateCookie ?? "" },
        }),
        e,
        ctx,
      ),
    );
    expect(cb.status).toBe(303);
    const row = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
      .bind("oauth-quest@example.org")
      .first<{ id: string }>();
    expect(row?.id).toBeTruthy();
    const qRow = await env.DB.prepare(
      "SELECT quest_id FROM member_quests WHERE member_id = ? AND quest_id = 'join_community'",
    )
      .bind(row!.id)
      .first<{ quest_id: string }>();
    expect(qRow?.quest_id).toBe("join_community");

    // Unverified email OAuth flow creates pending cookie and does not insert join_community.
    server.use(
      http.post("https://github.com/login/oauth/access_token", () =>
        HttpResponse.json({ access_token: "gh-uv-tok" }),
      ),
      http.get("https://api.github.com/user", () =>
        HttpResponse.json({ id: 999222, login: "uv_builder", name: "UV Builder" }),
      ),
      http.get("https://api.github.com/user/emails", () =>
        HttpResponse.json([{ email: "uv-oauth@example.org", primary: true, verified: false }]),
      ),
    );
    const sUv = await startOAuth("github", e, "?intent=login");
    const stUv = sUv.authUrl?.searchParams.get("state") ?? "";
    const cbUv = await runWithCtx((ctx) =>
      handleCallback(
        "github",
        new Request(`${ORIGIN}/api/auth/oauth/github/callback?code=c-uv&state=${stUv}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: sUv.stateCookie ?? "" },
        }),
        e,
        ctx,
      ),
    );
    expect(cbUv.headers.get("Location")).toContain("mode=oauth-complete");
    const uvMember = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
      .bind("uv-oauth@example.org")
      .first<{ id: string }>();
    expect(uvMember).toBeNull();
  });

  it("preserves next return path on intent=link and redirects back with linked=<provider>", async () => {
    const e = testEnv();
    const { handle: handleMe } = await import("../../../worker/routes/auth/me");
    const memberId = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO community_members (id, email, display_name, email_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
      .bind(memberId, "linker@example.org", "Linker", nowIso, nowIso, nowIso)
      .run();
    const session = await createMemberSession(env.DB, memberId);
    const rawCookie = `${SESSION_COOKIE_NAME}=${session.token}`;

    // Before linking: /api/auth/me returns empty linked_providers and configured_providers map.
    const meBefore = await handleMe(
      new Request(`${ORIGIN}/api/auth/me`, { headers: { Cookie: rawCookie } }),
      e,
    );
    expect(meBefore.status).toBe(200);
    const beforeBody = (await meBefore.json()) as {
      linked_providers: string[];
      configured_providers: Record<string, boolean>;
    };
    expect(beforeBody.linked_providers).toEqual([]);
    expect(beforeBody.configured_providers.google).toBe(true);

    // Start intent=link with safe next hash.
    const startRes = await handleStart(
      "google",
      new Request(
        `${ORIGIN}/api/auth/oauth/google/start?intent=link&next=${encodeURIComponent("/event-calendar/#subscribe-calendar")}`,
        { headers: { "CF-Connecting-IP": nextIp(), Cookie: rawCookie } },
      ),
      e,
    );
    expect(startRes.status).toBe(302);
    const authUrl = new URL(startRes.headers.get("Location")!);
    const st = authUrl.searchParams.get("state")!;
    const stateCookie = extractCookiePair(startRes, "cs_oauth_state") ?? "";

    server.use(
      http.post("https://oauth2.googleapis.com/token", () =>
        HttpResponse.json({ access_token: "g-link-tok" }),
      ),
      http.get("https://openidconnect.googleapis.com/v1/userinfo", () =>
        HttpResponse.json({
          sub: "google-sub-link-1",
          email: "linker@company.org",
          email_verified: true,
          name: "Linker",
        }),
      ),
    );

    const cbRes = await runWithCtx((ctx) =>
      handleCallback(
        "google",
        new Request(`${ORIGIN}/api/auth/oauth/google/callback?code=c-link&state=${st}`, {
          headers: { "CF-Connecting-IP": nextIp(), Cookie: stateCookie },
        }),
        e,
        ctx,
      ),
    );
    expect(cbRes.status).toBe(303);
    expect(cbRes.headers.get("Location")).toBe("/event-calendar/?linked=google#subscribe-calendar");

    // After linking: /api/auth/me includes "google" in linked_providers.
    const meAfter = await handleMe(
      new Request(`${ORIGIN}/api/auth/me`, { headers: { Cookie: rawCookie } }),
      e,
    );
    expect(meAfter.status).toBe(200);
    const afterBody = (await meAfter.json()) as { linked_providers: string[] };
    expect(afterBody.linked_providers).toEqual(["google"]);
  });

  it("classifies Microsoft work vs personal accounts without D1 schema changes and exposes it on /api/auth/me", async () => {
    const { classifyMicrosoftAccountType } = await import("../../../worker/lib/oauth");
    const { handle: handleMe } = await import("../../../worker/routes/auth/me");
    expect(
      classifyMicrosoftAccountType({
        provider_subject: "00000000-0000-0000-1234-567890abcdef",
        provider_email: "alice@outlook.com",
      }),
    ).toBe("personal");
    expect(classifyMicrosoftAccountType({ provider_subject: "0123456789abcdef" })).toBe("personal");
    expect(
      classifyMicrosoftAccountType({
        provider_subject: "11111111-2222-3333-4444-555555555555",
        provider_email: "founder@acme.com",
      }),
    ).toBe("work");
    expect(
      classifyMicrosoftAccountType({
        provider_subject: "opaque-id",
        provider_username: "founder@acme.onmicrosoft.com",
      }),
    ).toBe("work");
    expect(classifyMicrosoftAccountType({ provider_subject: "opaque-id", provider_email: "x@acme.com" })).toBeNull();
    expect(
      classifyMicrosoftAccountType({
        provider_subject: "opaque-id",
        provider_email: "user@outlook.company.com",
      }),
    ).toBeNull();
    expect(
      classifyMicrosoftAccountType({
        provider_subject: "opaque-id",
        provider_email: "user@live.unc.edu",
      }),
    ).toBeNull();
    expect(
      classifyMicrosoftAccountType({
        provider_subject: "opaque-id",
        provider_email: "user@hotmail..",
      }),
    ).toBeNull();
    expect(
      classifyMicrosoftAccountType({
        provider_subject: "opaque-id",
        provider_email: "user@passport.gov",
      }),
    ).toBeNull();
    expect(
      classifyMicrosoftAccountType({
        provider_subject: "33333333-4444-5555-6666-777777777777",
        provider_username: "alice_outlook.com#EXT#@contoso.onmicrosoft.com",
        provider_email: "alice@outlook.com",
      }),
    ).toBe("work");

    const e = testEnv();
    const memberId = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const olderIso = new Date(Date.now() - 60_000).toISOString();
    await env.DB.prepare(
      "INSERT INTO community_members (id, email, display_name, email_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
      .bind(memberId, "mswork@example.org", "MS Work", nowIso, nowIso, nowIso)
      .run();
    await env.DB.prepare(
      `INSERT INTO member_oauth_identities
         (id, member_id, provider, provider_subject, provider_username, provider_email, email_verified, created_at, updated_at, last_used_at)
       VALUES (?, ?, 'microsoft', ?, ?, ?, 1, ?, ?, ?)`,
    )
      .bind(
        crypto.randomUUID(),
        memberId,
        "22222222-3333-4444-5555-666666666666",
        "alex@company.com",
        "alex@company.com",
        olderIso,
        olderIso,
        olderIso,
      )
      .run();
    const session = await createMemberSession(env.DB, memberId);
    const meRes = await handleMe(
      new Request(`${ORIGIN}/api/auth/me`, { headers: { Cookie: `${SESSION_COOKIE_NAME}=${session.token}` } }),
      e,
    );
    expect(meRes.status).toBe(200);
    const body = (await meRes.json()) as {
      linked_providers: string[];
      microsoft_account_type: string | null;
    };
    expect(body.linked_providers).toEqual(["microsoft"]);
    expect(body.microsoft_account_type).toBe("work");

    // Newer ambiguous Microsoft row must NOT fall through to older "work" row.
    await env.DB.prepare(
      `INSERT INTO member_oauth_identities
         (id, member_id, provider, provider_subject, provider_username, provider_email, email_verified, created_at, updated_at, last_used_at)
       VALUES (?, ?, 'microsoft', ?, ?, ?, 1, ?, ?, ?)`,
    )
      .bind(crypto.randomUUID(), memberId, "opaque-newer", "alex@company.com", "alex@company.com", nowIso, nowIso, nowIso)
      .run();
    const meRes2 = await handleMe(
      new Request(`${ORIGIN}/api/auth/me`, { headers: { Cookie: `${SESSION_COOKIE_NAME}=${session.token}` } }),
      e,
    );
    expect(meRes2.status).toBe(200);
    const body2 = (await meRes2.json()) as { microsoft_account_type: string | null };
    expect(body2.microsoft_account_type).toBeNull();
  });
});
