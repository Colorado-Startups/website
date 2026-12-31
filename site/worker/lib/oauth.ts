// Zero-dependency WebCrypto OAuth 2.0 / OIDC engine for the 15 community
// sign-in providers. Tokens are used only inside the callback request to read
// identity claims and are never persisted to D1 or logged.

import { OAUTH_PROVIDER_IDS, type OAuthProviderId } from "../../src/lib/auth/oauth-catalog";
import { isValidEmail, normalizeEmail } from "./auth";
import { errText } from "./errors";
import { singleLine } from "./validate";

export const OAUTH_USER_AGENT = "coloradostartups-site (+https://coloradostartups.org)";
export const BLUESKY_ISSUER = "https://bsky.social";
export const BLUESKY_PAR_URL = "https://bsky.social/oauth/par";
export const BLUESKY_TOKEN_URL = "https://bsky.social/oauth/token";
export const BLUESKY_AUTHORIZE_URL = "https://bsky.social/oauth/authorize";
export const BLUESKY_PUBLIC_PROFILE_URL = "https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile";
export const BLUESKY_CLIENT_METADATA_PATH = "/api/auth/oauth/bluesky/client-metadata.json";
const OAUTH_FETCH_TIMEOUT_MS = 10_000;
const APPLE_AUDIENCE = "https://appleid.apple.com";

export type OAuthClientAuthMethod =
  | "client_secret_post"
  | "client_secret_basic"
  | "apple_client_secret_jwt"
  | "pkce_public_or_basic"
  | "atproto_dpop_par";

export interface DpopPrivateJwk {
  d: string;
  x: string;
  y: string;
}

export function blueskyClientIdFor(origin: string): string {
  return `${origin}${BLUESKY_CLIENT_METADATA_PATH}`;
}

export function buildBlueskyClientMetadata(origin: string) {
  return {
    client_id: blueskyClientIdFor(origin),
    client_name: "Colorado Startups",
    client_uri: origin,
    redirect_uris: [`${origin}/api/auth/oauth/bluesky/callback`],
    scope: "atproto",
    grant_types: ["authorization_code"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    dpop_bound_access_tokens: true,
    application_type: "web",
  };
}

interface ProviderConfig {
  id: OAuthProviderId;
  authorizeUrl: string;
  tokenUrl: string;
  userinfoUrl?: string;
  jwksUrl?: string;
  issuer?: string;
  scope: string;
  pkce: boolean;
  responseMode?: "form_post";
  clientAuth: OAuthClientAuthMethod;
  acceptJson?: boolean;
  requiresEmailField?: boolean;
  extraAuthorizeParams?: Readonly<Record<string, string>>;
}

export const PROVIDER_CONFIGS: Readonly<Record<OAuthProviderId, ProviderConfig>> = {
  huggingface: {
    id: "huggingface",
    authorizeUrl: "https://huggingface.co/oauth/authorize",
    tokenUrl: "https://huggingface.co/oauth/token",
    userinfoUrl: "https://huggingface.co/oauth/userinfo",
    scope: "openid profile email",
    pkce: true,
    clientAuth: "client_secret_basic",
  },
  apple: {
    id: "apple",
    authorizeUrl: "https://appleid.apple.com/auth/authorize",
    tokenUrl: "https://appleid.apple.com/auth/token",
    jwksUrl: "https://appleid.apple.com/auth/keys",
    issuer: APPLE_AUDIENCE,
    scope: "name email",
    pkce: true,
    responseMode: "form_post",
    clientAuth: "apple_client_secret_jwt",
  },
  github: {
    id: "github",
    authorizeUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    userinfoUrl: "https://api.github.com/user",
    scope: "read:user user:email",
    pkce: true,
    clientAuth: "client_secret_post",
    acceptJson: true,
  },
  claude: {
    id: "claude",
    authorizeUrl: "https://auth.claude.com/oauth/authorize",
    tokenUrl: "https://auth.claude.com/v1/oauth/token",
    userinfoUrl: "https://auth.claude.com/v1/oauth/userinfo",
    jwksUrl: "https://identity.anthropic.com/users/jwks.json",
    issuer: "https://identity.anthropic.com/users",
    scope: "openid profile email",
    pkce: true,
    clientAuth: "client_secret_post",
  },
  chatgpt: {
    id: "chatgpt",
    authorizeUrl: "https://auth.openai.com/api/accounts/authorize",
    tokenUrl: "https://auth.openai.com/api/accounts/oauth/token",
    jwksUrl: "https://auth.openai.com/.well-known/jwks.json",
    issuer: "https://auth.openai.com",
    scope: "openid profile email",
    pkce: true,
    clientAuth: "client_secret_post",
  },
  google: {
    id: "google",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    userinfoUrl: "https://openidconnect.googleapis.com/v1/userinfo",
    scope: "openid profile email",
    pkce: true,
    clientAuth: "client_secret_post",
  },
  microsoft: {
    id: "microsoft",
    authorizeUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    userinfoUrl: "https://graph.microsoft.com/v1.0/me",
    jwksUrl: "https://login.microsoftonline.com/common/discovery/v2.0/keys",
    scope: "openid profile email User.Read",
    pkce: true,
    clientAuth: "client_secret_post",
  },
  bluesky: {
    id: "bluesky",
    authorizeUrl: BLUESKY_AUTHORIZE_URL,
    tokenUrl: BLUESKY_TOKEN_URL,
    issuer: BLUESKY_ISSUER,
    scope: "atproto",
    pkce: true,
    clientAuth: "atproto_dpop_par",
  },
  civitai: {
    id: "civitai",
    authorizeUrl: "https://auth.civitai.com/api/auth/oauth/authorize",
    tokenUrl: "https://auth.civitai.com/api/auth/oauth/token",
    userinfoUrl: "https://auth.civitai.com/api/auth/oauth/userinfo",
    scope: "UserRead",
    pkce: true,
    clientAuth: "client_secret_post",
  },
  discord: {
    id: "discord",
    authorizeUrl: "https://discord.com/oauth2/authorize",
    tokenUrl: "https://discord.com/api/oauth2/token",
    userinfoUrl: "https://discord.com/api/users/@me",
    scope: "identify email",
    pkce: true,
    clientAuth: "client_secret_post",
  },
  gitlab: {
    id: "gitlab",
    authorizeUrl: "https://gitlab.com/oauth/authorize",
    tokenUrl: "https://gitlab.com/oauth/token",
    userinfoUrl: "https://gitlab.com/oauth/userinfo",
    scope: "openid profile email",
    pkce: true,
    clientAuth: "client_secret_post",
  },
  kaggle: {
    id: "kaggle",
    authorizeUrl: "https://www.kaggle.com/api/v1/oauth2/authorize",
    tokenUrl: "https://www.kaggle.com/api/v1/oauth2/token",
    scope: "datasets.get:*",
    pkce: true,
    clientAuth: "pkce_public_or_basic",
  },
  linkedin: {
    id: "linkedin",
    authorizeUrl: "https://www.linkedin.com/oauth/v2/authorization",
    tokenUrl: "https://www.linkedin.com/oauth/v2/accessToken",
    userinfoUrl: "https://api.linkedin.com/v2/userinfo",
    scope: "openid profile email",
    pkce: false,
    clientAuth: "client_secret_post",
  },
  slack: {
    id: "slack",
    authorizeUrl: "https://slack.com/openid/connect/authorize",
    tokenUrl: "https://slack.com/api/openid.connect.token",
    userinfoUrl: "https://slack.com/api/openid.connect.userInfo",
    scope: "openid profile email",
    pkce: false,
    clientAuth: "client_secret_post",
  },
  orcid: {
    id: "orcid",
    authorizeUrl: "https://orcid.org/oauth/authorize",
    tokenUrl: "https://orcid.org/oauth/token",
    userinfoUrl: "https://orcid.org/oauth/userinfo",
    scope: "openid",
    pkce: false,
    clientAuth: "client_secret_post",
  },
};

export interface OAuthCredentials {
  clientId: string;
  clientSecret?: string;
}

export type MicrosoftAccountType = "work" | "personal" | null;

const PERSONAL_MSA_DOMAIN_RE = /@(?:outlook|hotmail|live|msn|windowslive|passport)\.[a-z.]{2,}$/i;
const PERSONAL_MSA_CID_RE = /^[0-9a-f]{16}$/i;
const PERSONAL_MSA_GUID_RE = /^00000000-0000-0000-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Classifies a stored Microsoft OAuth identity row as work (Microsoft 365 /
 * Entra ID) or personal (Outlook.com / MSA) without extra D1 columns.
 * Returns null when ambiguous so the UI safely offers both options.
 */
export function classifyMicrosoftAccountType(row: {
  provider_subject?: string | null;
  provider_username?: string | null;
  provider_email?: string | null;
}): MicrosoftAccountType {
  const email = row.provider_email?.trim() ?? "";
  const username = row.provider_username?.trim() ?? "";
  const subject = row.provider_subject?.trim() ?? "";
  if (PERSONAL_MSA_DOMAIN_RE.test(email) || PERSONAL_MSA_DOMAIN_RE.test(username)) {
    return "personal";
  }
  if (PERSONAL_MSA_CID_RE.test(subject) || PERSONAL_MSA_GUID_RE.test(subject)) {
    return "personal";
  }
  if (/\.onmicrosoft\.com$/i.test(username) || /\.onmicrosoft\.com$/i.test(email)) {
    return "work";
  }
  if (UUID_RE.test(subject) && !PERSONAL_MSA_GUID_RE.test(subject)) {
    return "work";
  }
  return null;
}

export interface OAuthProfile {
  provider: OAuthProviderId;
  subject: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
  username: string | null;
}

export function getOAuthSigningSecret(env: Env): string | null {
  return env.OAUTH_STATE_SECRET || env.PASSWORD_PEPPER || null;
}

function getClientCredentials(provider: OAuthProviderId, env: Env): OAuthCredentials | null {
  switch (provider) {
    case "huggingface":
      return env.HUGGINGFACE_CLIENT_ID && env.HUGGINGFACE_CLIENT_SECRET
        ? { clientId: env.HUGGINGFACE_CLIENT_ID, clientSecret: env.HUGGINGFACE_CLIENT_SECRET }
        : null;
    case "apple":
      return env.APPLE_CLIENT_ID && env.APPLE_TEAM_ID && env.APPLE_KEY_ID && env.APPLE_PRIVATE_KEY
        ? { clientId: env.APPLE_CLIENT_ID }
        : null;
    case "github":
      return env.GITHUB_OAUTH_CLIENT_ID && env.GITHUB_OAUTH_CLIENT_SECRET
        ? { clientId: env.GITHUB_OAUTH_CLIENT_ID, clientSecret: env.GITHUB_OAUTH_CLIENT_SECRET }
        : null;
    case "claude":
      return env.CLAUDE_CLIENT_ID && env.CLAUDE_CLIENT_SECRET
        ? { clientId: env.CLAUDE_CLIENT_ID, clientSecret: env.CLAUDE_CLIENT_SECRET }
        : null;
    case "chatgpt":
      return env.OPENAI_CLIENT_ID && env.OPENAI_CLIENT_SECRET
        ? { clientId: env.OPENAI_CLIENT_ID, clientSecret: env.OPENAI_CLIENT_SECRET }
        : null;
    case "google":
      return env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET
        ? { clientId: env.GOOGLE_OAUTH_CLIENT_ID, clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET }
        : null;
    case "microsoft":
      return env.MICROSOFT_OAUTH_CLIENT_ID && env.MICROSOFT_OAUTH_CLIENT_SECRET
        ? { clientId: env.MICROSOFT_OAUTH_CLIENT_ID, clientSecret: env.MICROSOFT_OAUTH_CLIENT_SECRET }
        : null;
    case "bluesky":
      return null;
    case "civitai":
      return env.CIVITAI_CLIENT_ID && env.CIVITAI_CLIENT_SECRET
        ? { clientId: env.CIVITAI_CLIENT_ID, clientSecret: env.CIVITAI_CLIENT_SECRET }
        : null;
    case "discord":
      return env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET
        ? { clientId: env.DISCORD_CLIENT_ID, clientSecret: env.DISCORD_CLIENT_SECRET }
        : null;
    case "gitlab":
      return env.GITLAB_CLIENT_ID && env.GITLAB_CLIENT_SECRET
        ? { clientId: env.GITLAB_CLIENT_ID, clientSecret: env.GITLAB_CLIENT_SECRET }
        : null;
    case "kaggle":
      return env.KAGGLE_CLIENT_ID
        ? { clientId: env.KAGGLE_CLIENT_ID, clientSecret: env.KAGGLE_CLIENT_SECRET }
        : null;
    case "linkedin":
      return env.LINKEDIN_OAUTH_CLIENT_ID && env.LINKEDIN_OAUTH_CLIENT_SECRET
        ? { clientId: env.LINKEDIN_OAUTH_CLIENT_ID, clientSecret: env.LINKEDIN_OAUTH_CLIENT_SECRET }
        : null;
    case "slack":
      return env.SLACK_OAUTH_CLIENT_ID && env.SLACK_OAUTH_CLIENT_SECRET
        ? { clientId: env.SLACK_OAUTH_CLIENT_ID, clientSecret: env.SLACK_OAUTH_CLIENT_SECRET }
        : null;
    case "orcid":
      return env.ORCID_CLIENT_ID && env.ORCID_CLIENT_SECRET
        ? { clientId: env.ORCID_CLIENT_ID, clientSecret: env.ORCID_CLIENT_SECRET }
        : null;
  }
}

export function isProviderConfigured(provider: OAuthProviderId, env: Env): boolean {
  if (provider === "bluesky") {
    return Boolean(getOAuthSigningSecret(env));
  }
  return Boolean(getOAuthSigningSecret(env) && getClientCredentials(provider, env));
}

export function listConfiguredProviders(env: Env): Record<OAuthProviderId, boolean> {
  const out = {} as Record<OAuthProviderId, boolean>;
  for (const id of OAUTH_PROVIDER_IDS) {
    out[id] = isProviderConfigured(id, env);
  }
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function textToBase64Url(text: string): string {
  return bytesToBase64Url(new TextEncoder().encode(text));
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padded = input.replaceAll("-", "+").replaceAll("_", "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  try {
    const binary = atob(padded + "=".repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.byteLength !== bb.byteLength) return false;
  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual(x: ArrayBuffer | ArrayBufferView, y: ArrayBuffer | ArrayBufferView): boolean;
  };
  return subtle.timingSafeEqual(ab, bb);
}

export async function signPayload(secret: string, payload: unknown): Promise<string> {
  const enc = new TextEncoder();
  const body = textToBase64Url(JSON.stringify(payload));
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(body)));
  return `${body}.${bytesToBase64Url(sig)}`;
}

export async function verifySignedPayload<T>(secret: string, token: string | null): Promise<T | null> {
  if (!token) return null;
  const dot = token.indexOf(".");
  if (dot <= 0 || dot !== token.lastIndexOf(".")) return null;
  const body = token.slice(0, dot);
  const sigBytes = base64UrlToBytes(token.slice(dot + 1));
  if (!sigBytes) return null;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify("HMAC", key, sigBytes, enc.encode(body));
  if (!valid) return null;
  const rawBytes = base64UrlToBytes(body);
  if (!rawBytes) return null;
  try {
    return JSON.parse(new TextDecoder().decode(rawBytes)) as T;
  } catch {
    return null;
  }
}

export async function createPkce(): Promise<{ codeVerifier: string; codeChallenge: string }> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const codeVerifier = bytesToBase64Url(bytes);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codeVerifier));
  return {
    codeVerifier,
    codeChallenge: bytesToBase64Url(new Uint8Array(digest)),
  };
}

function pemToDerBytes(pem: string): Uint8Array<ArrayBuffer> | null {
  const cleaned = pem
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN [A-Z0-9 ]+-----/g, "")
    .replace(/-----END [A-Z0-9 ]+-----/g, "")
    .replace(/\s+/g, "");
  if (!cleaned) return null;
  try {
    const binary = atob(cleaned);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export async function signAppleClientSecret(env: Env, now: Date = new Date()): Promise<string> {
  if (!env.APPLE_CLIENT_ID || !env.APPLE_TEAM_ID || !env.APPLE_KEY_ID || !env.APPLE_PRIVATE_KEY) {
    throw new Error("Missing Apple OAuth credentials");
  }
  const der = pemToDerBytes(env.APPLE_PRIVATE_KEY);
  if (!der) throw new Error("Invalid APPLE_PRIVATE_KEY format");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    der,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const nowSec = Math.floor(now.getTime() / 1000);
  const header = textToBase64Url(JSON.stringify({ alg: "ES256", kid: env.APPLE_KEY_ID, typ: "JWT" }));
  const claims = textToBase64Url(
    JSON.stringify({
      iss: env.APPLE_TEAM_ID,
      iat: nowSec,
      exp: nowSec + 300,
      aud: APPLE_AUDIENCE,
      sub: env.APPLE_CLIENT_ID,
    }),
  );
  const signingInput = `${header}.${claims}`;
  // WebCrypto ECDSA sign returns raw IEEE P1363 (r || s) bytes, which matches JWS ES256.
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      new TextEncoder().encode(signingInput),
    ),
  );
  return `${signingInput}.${bytesToBase64Url(signature)}`;
}

interface JwkKey extends JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

export interface IdTokenClaims {
  iss?: string;
  aud?: string | string[];
  exp?: number;
  sub?: string;
  nonce?: string;
  email?: string;
  email_verified?: boolean | string;
  tid?: string;
  xms_edov?: boolean | string;
  name?: string;
  preferred_username?: string;
  given_name?: string;
  family_name?: string;
}

export async function verifyOidcIdToken(
  idToken: string,
  opts: {
    jwksUrl: string;
    issuer: string | ((iss: string, claims: IdTokenClaims) => boolean);
    audience: string;
    nonce?: string;
    now?: Date;
  },
): Promise<IdTokenClaims> {
  const parts = idToken.split(".");
  if (parts.length !== 3) throw new Error("Malformed id_token");
  const [headerB64, payloadB64, sigB64] = parts as [string, string, string];
  const headerBytes = base64UrlToBytes(headerB64);
  const payloadBytes = base64UrlToBytes(payloadB64);
  const sigBytes = base64UrlToBytes(sigB64);
  if (!headerBytes || !payloadBytes || !sigBytes) throw new Error("Invalid id_token encoding");

  const header = JSON.parse(new TextDecoder().decode(headerBytes)) as { alg?: string; kid?: string };
  const claims = JSON.parse(new TextDecoder().decode(payloadBytes)) as IdTokenClaims;

  if (header.alg !== "RS256" && header.alg !== "ES256") {
    throw new Error(`Unsupported id_token alg: ${String(header.alg)}`);
  }

  const jwksRes = await fetchWithTimeout(opts.jwksUrl, {
    headers: { Accept: "application/json", "User-Agent": OAUTH_USER_AGENT },
  });
  if (!jwksRes.ok) throw new Error(`JWKS fetch failed: ${jwksRes.status}`);
  const jwks = (await jwksRes.json()) as { keys?: JwkKey[] };
  const keys = Array.isArray(jwks.keys) ? jwks.keys : [];
  const candidates = header.kid ? keys.filter((k) => k.kid === header.kid) : keys;
  const jwk = candidates.find((k) => (header.alg === "RS256" ? k.kty === "RSA" : k.kty === "EC"));
  if (!jwk) throw new Error("Matching JWKS key not found");

  const importAlg =
    header.alg === "RS256"
      ? ({ name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const)
      : ({ name: "ECDSA", namedCurve: "P-256" } as const);
  const verifyAlg =
    header.alg === "RS256"
      ? ({ name: "RSASSA-PKCS1-v1_5" } as const)
      : ({ name: "ECDSA", hash: "SHA-256" } as const);

  const cryptoKey = await crypto.subtle.importKey("jwk", jwk, importAlg, false, ["verify"]);
  const verified = await crypto.subtle.verify(
    verifyAlg,
    cryptoKey,
    sigBytes,
    new TextEncoder().encode(`${headerB64}.${payloadB64}`),
  );
  if (!verified) throw new Error("Invalid id_token signature");

  const nowSec = Math.floor((opts.now ?? new Date()).getTime() / 1000);
  const issuerOk =
    typeof opts.issuer === "function"
      ? typeof claims.iss === "string" && opts.issuer(claims.iss, claims)
      : claims.iss === opts.issuer;
  if (!issuerOk) throw new Error("Invalid id_token issuer");
  const audMatch = Array.isArray(claims.aud)
    ? claims.aud.includes(opts.audience)
    : claims.aud === opts.audience;
  if (!audMatch) throw new Error("Invalid id_token audience");
  if (typeof claims.exp !== "number" || claims.exp <= nowSec - 60) throw new Error("Expired id_token");
  if (opts.nonce && claims.nonce !== opts.nonce) throw new Error("Invalid id_token nonce");
  if (typeof claims.sub !== "string" || !claims.sub) throw new Error("Missing id_token sub");

  return claims;
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OAUTH_FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function buildAuthorizeUrl(
  provider: OAuthProviderId,
  env: Env,
  params: {
    redirectUri: string;
    state: string;
    codeChallenge: string;
    nonce: string;
  },
): string {
  const cfg = PROVIDER_CONFIGS[provider];
  const creds = getClientCredentials(provider, env);
  if (!creds) throw new Error(`Provider ${provider} not configured`);

  const url = new URL(cfg.authorizeUrl);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", creds.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("scope", cfg.scope);
  url.searchParams.set("state", params.state);
  if (cfg.pkce) {
    url.searchParams.set("code_challenge", params.codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
  }
  if (cfg.responseMode) {
    url.searchParams.set("response_mode", cfg.responseMode);
  }
  if (cfg.jwksUrl || cfg.scope.split(" ").includes("openid")) {
    url.searchParams.set("nonce", params.nonce);
  }
  if (cfg.extraAuthorizeParams) {
    for (const [k, v] of Object.entries(cfg.extraAuthorizeParams)) {
      url.searchParams.set(k, v);
    }
  }
  return url.toString();
}

function cleanOptionalText(raw: unknown, maxLen: number): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = singleLine(raw).slice(0, maxLen);
  return cleaned || null;
}

function parseBoolClaim(raw: unknown): boolean {
  return raw === true || raw === "true";
}

function cleanVerifiedEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const normalized = normalizeEmail(raw);
  return isValidEmail(normalized) ? normalized : null;
}

function parseAppleUserName(rawUserJson: string | null | undefined): string | null {
  if (!rawUserJson) return null;
  try {
    const parsed = JSON.parse(rawUserJson) as { name?: { firstName?: string; lastName?: string } };
    const first = cleanOptionalText(parsed.name?.firstName, 60) ?? "";
    const last = cleanOptionalText(parsed.name?.lastName, 60) ?? "";
    const combined = `${first} ${last}`.trim().slice(0, 120);
    return combined || null;
  } catch {
    return null;
  }
}

async function fetchJsonRecord(url: string, accessToken: string): Promise<Record<string, unknown>> {
  const res = await fetchWithTimeout(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
      "User-Agent": OAUTH_USER_AGENT,
    },
  });
  if (!res.ok) throw new Error(`Userinfo failed (${res.status})`);
  const data: unknown = await res.json();
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Invalid userinfo JSON");
  }
  return data as Record<string, unknown>;
}

interface TokenResponse {
  access_token?: string;
  id_token?: string;
  user_id?: string | number;
  username?: string;
  orcid?: string;
  name?: string;
  ok?: boolean;
}

export async function generateDpopKeyPair(): Promise<DpopPrivateJwk> {
  const pair = (await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey;
  if (!jwk.d || !jwk.x || !jwk.y) {
    throw new Error("Failed to export ECDSA P-256 DPoP key");
  }
  return { d: jwk.d, x: jwk.x, y: jwk.y };
}

export async function signDpopProof(
  jwk: DpopPrivateJwk,
  opts: { htm: "POST" | "GET"; htu: string; nonce?: string | null; now?: Date },
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: "EC", crv: "P-256", d: jwk.d, x: jwk.x, y: jwk.y, ext: false },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const nowSec = Math.floor((opts.now ?? new Date()).getTime() / 1000);
  const header = textToBase64Url(
    JSON.stringify({
      typ: "dpop+jwt",
      alg: "ES256",
      jwk: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y },
    }),
  );
  const payload: Record<string, unknown> = {
    jti: crypto.randomUUID(),
    htm: opts.htm,
    htu: opts.htu,
    iat: nowSec,
  };
  if (opts.nonce) {
    payload.nonce = opts.nonce;
  }
  const signingInput = `${header}.${textToBase64Url(JSON.stringify(payload))}`;
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      new TextEncoder().encode(signingInput),
    ),
  );
  return `${signingInput}.${bytesToBase64Url(signature)}`;
}

async function postWithDpopNonce(
  url: string,
  body: string,
  dpopKey: DpopPrivateJwk,
  initialNonce?: string | null,
  now?: Date,
): Promise<{ res: Response; nonce: string | null }> {
  let nonce = initialNonce ?? null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const proof = await signDpopProof(dpopKey, { htm: "POST", htu: url, nonce, now });
    const res = await fetchWithTimeout(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        "User-Agent": OAUTH_USER_AGENT,
        DPoP: proof,
      },
      body,
    });
    const nextNonce = res.headers.get("DPoP-Nonce");
    if (nextNonce) nonce = nextNonce;
    if (attempt === 0 && (res.status === 400 || res.status === 401) && nextNonce) {
      let shouldRetry = false;
      try {
        const cloned = (await res.clone().json()) as { error?: string };
        shouldRetry = cloned.error === "use_dpop_nonce";
      } catch {
        shouldRetry = false;
      }
      if (shouldRetry) continue;
    }
    return { res, nonce };
  }
  throw new Error("DPoP nonce negotiation exhausted");
}

export async function startBlueskyPar(opts: {
  origin: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  now?: Date;
}): Promise<{ authorizeUrl: string; dpopKey: DpopPrivateJwk; dpopNonce: string | null }> {
  const clientId = blueskyClientIdFor(opts.origin);
  const dpopKey = await generateDpopKeyPair();
  const form = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: opts.redirectUri,
    scope: "atproto",
    state: opts.state,
    code_challenge: opts.codeChallenge,
    code_challenge_method: "S256",
  });
  const { res, nonce } = await postWithDpopNonce(BLUESKY_PAR_URL, form.toString(), dpopKey, null, opts.now);
  if (!res.ok) {
    throw new Error(`Bluesky PAR failed (${res.status})`);
  }
  const parBody = (await res.json()) as { request_uri?: string };
  if (typeof parBody.request_uri !== "string" || !parBody.request_uri) {
    throw new Error("Missing request_uri from Bluesky PAR response");
  }
  const authUrl = new URL(BLUESKY_AUTHORIZE_URL);
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("request_uri", parBody.request_uri);
  return { authorizeUrl: authUrl.toString(), dpopKey, dpopNonce: nonce };
}

export async function exchangeAndFetchProfile(
  provider: OAuthProviderId,
  env: Env,
  opts: {
    code: string;
    redirectUri: string;
    codeVerifier: string;
    nonce: string;
    appleUserJson?: string | null;
    origin?: string;
    dpopKey?: DpopPrivateJwk | null;
    dpopNonce?: string | null;
    now?: Date;
  },
): Promise<OAuthProfile> {
  const cfg = PROVIDER_CONFIGS[provider];

  // Bluesky AT Protocol OAuth uses public client metadata + DPoP (ES256) + PAR.
  if (provider === "bluesky") {
    if (!opts.dpopKey || !opts.origin) {
      throw new Error("Missing Bluesky DPoP session state");
    }
    const clientId = blueskyClientIdFor(opts.origin);
    const form = new URLSearchParams({
      grant_type: "authorization_code",
      code: opts.code,
      redirect_uri: opts.redirectUri,
      client_id: clientId,
      code_verifier: opts.codeVerifier,
    });
    const { res } = await postWithDpopNonce(cfg.tokenUrl, form.toString(), opts.dpopKey, opts.dpopNonce, opts.now);
    if (!res.ok) {
      throw new Error(`Token exchange failed for bluesky (${res.status})`);
    }
    const tokens = (await res.json()) as { sub?: string };
    if (typeof tokens.sub !== "string" || !/^did:[a-z]+:[A-Za-z0-9._:%-]+$/.test(tokens.sub)) {
      throw new Error("Missing Bluesky DID subject");
    }
    const subject = cleanOptionalText(tokens.sub, 128);
    if (!subject) throw new Error("Invalid Bluesky DID subject");
    let username: string | null = null;
    let displayName: string | null = null;
    try {
      const profileRes = await fetchWithTimeout(
        `${BLUESKY_PUBLIC_PROFILE_URL}?actor=${encodeURIComponent(subject)}`,
        { headers: { Accept: "application/json", "User-Agent": OAUTH_USER_AGENT } },
      );
      if (profileRes.ok) {
        const profile = (await profileRes.json()) as { handle?: string; displayName?: string };
        username = cleanOptionalText(profile.handle, 80);
        displayName = cleanOptionalText(profile.displayName, 120) ?? username;
      }
    } catch (err) {
      console.error("bluesky profile lookup failed:", errText(err));
    }
    return {
      provider: "bluesky",
      subject,
      email: null,
      emailVerified: false,
      displayName,
      username,
    };
  }

  const creds = getClientCredentials(provider, env);
  if (!creds) throw new Error(`Provider ${provider} not configured`);

  const form = new URLSearchParams();
  form.set("grant_type", "authorization_code");
  form.set("code", opts.code);
  form.set("redirect_uri", opts.redirectUri);
  if (cfg.pkce) {
    form.set("code_verifier", opts.codeVerifier);
  }

  const headers = new Headers({
    "Content-Type": "application/x-www-form-urlencoded",
    Accept: cfg.acceptJson ? "application/json" : "application/json",
    "User-Agent": OAUTH_USER_AGENT,
  });

  if (cfg.clientAuth === "client_secret_basic") {
    const basic = btoa(`${creds.clientId}:${creds.clientSecret ?? ""}`);
    headers.set("Authorization", `Basic ${basic}`);
  } else if (cfg.clientAuth === "pkce_public_or_basic") {
    if (creds.clientSecret) {
      const basic = btoa(`${creds.clientId}:${creds.clientSecret}`);
      headers.set("Authorization", `Basic ${basic}`);
    } else {
      form.set("client_id", creds.clientId);
    }
  } else if (cfg.clientAuth === "apple_client_secret_jwt") {
    const appleSecret = await signAppleClientSecret(env, opts.now);
    form.set("client_id", creds.clientId);
    form.set("client_secret", appleSecret);
  } else {
    form.set("client_id", creds.clientId);
    if (creds.clientSecret) form.set("client_secret", creds.clientSecret);
  }

  const tokenRes = await fetchWithTimeout(cfg.tokenUrl, {
    method: "POST",
    headers,
    body: form.toString(),
  });
  if (!tokenRes.ok) {
    throw new Error(`Token exchange failed for ${provider} (${tokenRes.status})`);
  }
  const tokens = (await tokenRes.json()) as TokenResponse;
  if (provider === "slack" && tokens.ok === false) {
    throw new Error("Slack token exchange returned ok=false");
  }

  // Providers returning verified identity via OIDC id_token (Apple, ChatGPT, and optional Claude).
  if (provider === "apple" || provider === "chatgpt") {
    if (!tokens.id_token || !cfg.jwksUrl || !cfg.issuer) {
      throw new Error(`Missing id_token for ${provider}`);
    }
    const claims = await verifyOidcIdToken(tokens.id_token, {
      jwksUrl: cfg.jwksUrl,
      issuer: cfg.issuer,
      audience: creds.clientId,
      nonce: opts.nonce,
      now: opts.now,
    });
    const email = cleanVerifiedEmail(claims.email);
    const emailVerified = email !== null && parseBoolClaim(claims.email_verified);
    const displayName =
      provider === "apple"
        ? parseAppleUserName(opts.appleUserJson) ?? cleanOptionalText(claims.name, 120)
        : cleanOptionalText(claims.name, 120);
    return {
      provider,
      subject: String(claims.sub),
      email,
      emailVerified,
      displayName,
      username: cleanOptionalText(claims.preferred_username, 80),
    };
  }

  // Kaggle returns user_id and username directly on the token response.
  if (provider === "kaggle") {
    const subject = tokens.user_id !== undefined ? String(tokens.user_id) : cleanOptionalText(tokens.username, 120);
    if (!subject) throw new Error("Missing Kaggle user identifier");
    const username = cleanOptionalText(tokens.username, 80);
    return {
      provider,
      subject,
      email: null,
      emailVerified: false,
      displayName: username,
      username,
    };
  }

  // Claude supports both signed id_token and userinfo endpoint; verify id_token when present.
  if (provider === "claude" && tokens.id_token && cfg.jwksUrl && cfg.issuer) {
    const claims = await verifyOidcIdToken(tokens.id_token, {
      jwksUrl: cfg.jwksUrl,
      issuer: cfg.issuer,
      audience: creds.clientId,
      nonce: opts.nonce,
      now: opts.now,
    });
    const email = cleanVerifiedEmail(claims.email);
    const emailVerified = email !== null && parseBoolClaim(claims.email_verified);
    return {
      provider,
      subject: String(claims.sub),
      email,
      emailVerified,
      displayName: cleanOptionalText(claims.name, 120),
      username: cleanOptionalText(claims.preferred_username, 80),
    };
  }

  const accessToken = tokens.access_token;
  if (!accessToken || !cfg.userinfoUrl) {
    throw new Error(`Missing access_token or userinfoUrl for ${provider}`);
  }

  // GitHub requires /user + /user/emails to confirm verified primary email.
  if (provider === "github") {
    const user = await fetchJsonRecord(cfg.userinfoUrl, accessToken);
    const subject = user.id !== undefined ? String(user.id) : "";
    if (!subject) throw new Error("Missing GitHub user id");
    let email: string | null = null;
    let emailVerified = false;
    try {
      const emailsRes = await fetchWithTimeout("https://api.github.com/user/emails", {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/vnd.github+json",
          "User-Agent": OAUTH_USER_AGENT,
        },
      });
      if (emailsRes.ok) {
        const list = (await emailsRes.json()) as Array<{ email?: string; primary?: boolean; verified?: boolean }>;
        if (Array.isArray(list)) {
          const primaryVerified = list.find((e) => e.primary && e.verified && e.email);
          const anyVerified = primaryVerified ?? list.find((e) => e.verified && e.email);
          if (anyVerified?.email) {
            email = cleanVerifiedEmail(anyVerified.email);
            emailVerified = email !== null;
          }
        }
      }
    } catch (err) {
      console.error("github emails lookup failed:", errText(err));
    }
    return {
      provider,
      subject,
      email,
      emailVerified,
      displayName: cleanOptionalText(user.name, 120) ?? cleanOptionalText(user.login, 120),
      username: cleanOptionalText(user.login, 80),
    };
  }

  // Microsoft Graph /v1.0/me uses id, displayName, mail / userPrincipalName.
  // For multi-tenant /common sign-in (nOAuth defense), derive email strictly
  // from the verified id_token claims.email and trust it only when personal MSA
  // tenant or xms_edov === true. Never merge Graph mail/UPN into emailVerified.
  if (provider === "microsoft") {
    const info = await fetchJsonRecord(cfg.userinfoUrl, accessToken);
    const subject = cleanOptionalText(info.id, 128);
    if (!subject) throw new Error("Missing Microsoft user id");
    let email: string | null = null;
    let emailVerified = false;
    let displayName = cleanOptionalText(info.displayName, 120);
    if (tokens.id_token && cfg.jwksUrl) {
      const claims = await verifyOidcIdToken(tokens.id_token, {
        jwksUrl: cfg.jwksUrl,
        issuer: (iss, c) =>
          typeof c.tid === "string" &&
          c.tid.length > 0 &&
          iss === `https://login.microsoftonline.com/${c.tid}/v2.0`,
        audience: creds.clientId,
        nonce: opts.nonce,
        now: opts.now,
      });
      email = cleanVerifiedEmail(claims.email);
      displayName = displayName ?? cleanOptionalText(claims.name, 120);
      const isPersonalMsa = claims.tid === "9188040d-6c67-4c5b-b112-36a304b66dad";
      emailVerified = email !== null && (isPersonalMsa || parseBoolClaim(claims.xms_edov));
    }
    return {
      provider,
      subject,
      email,
      emailVerified,
      displayName,
      username: cleanOptionalText(info.userPrincipalName, 80),
    };
  }

  // Discord returns email + verified boolean.
  if (provider === "discord") {
    const info = await fetchJsonRecord(cfg.userinfoUrl, accessToken);
    const subject = cleanOptionalText(info.id, 128);
    if (!subject) throw new Error("Missing Discord user id");
    const email = cleanVerifiedEmail(info.email);
    const emailVerified = email !== null && parseBoolClaim(info.verified);
    return {
      provider,
      subject,
      email,
      emailVerified,
      displayName: cleanOptionalText(info.global_name, 120) ?? cleanOptionalText(info.username, 120),
      username: cleanOptionalText(info.username, 80),
    };
  }

  // Standard OIDC / OAuth userinfo providers (Hugging Face, CivitAI, GitLab, LinkedIn, Slack, ORCID, Claude fallback, Google).
  const info = await fetchJsonRecord(cfg.userinfoUrl, accessToken);
  const subject =
    cleanOptionalText(info.sub, 128) ??
    cleanOptionalText(info.id, 128) ??
    (typeof info.id === "number" ? String(info.id) : null) ??
    cleanOptionalText(tokens.orcid, 64);
  if (!subject) throw new Error(`Missing user subject for ${provider}`);

  const email = cleanVerifiedEmail(info.email);
  const rawEmailVerified = info.email_verified ?? info.emailVerified;
  const emailVerified = email !== null && parseBoolClaim(rawEmailVerified);

  return {
    provider,
    subject,
    email,
    emailVerified,
    displayName:
      cleanOptionalText(info.name, 120) ??
      cleanOptionalText(info.preferred_username, 120) ??
      cleanOptionalText(info.username, 120) ??
      cleanOptionalText(tokens.name, 120),
    username:
      cleanOptionalText(info.preferred_username, 80) ??
      cleanOptionalText(info.username, 80) ??
      (provider === "orcid" ? subject : null),
  };
}
