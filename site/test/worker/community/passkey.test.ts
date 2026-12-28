import {
  bytesToBase64Url,
  exportMlKem768PrivateSeed,
  generateMlKem768KeyPair,
} from "@colorado-startups/post-quantum-encrypted-logins/core";
import {
  COSE_ALG_ES256,
  COSE_ALG_ML_DSA_65,
  COSE_CRV_P256,
  COSE_KTY_AKP,
  COSE_KTY_EC2,
  encodeCbor,
  encodeCosePublicKey,
  ML_DSA_WEBCRYPTO_NAMES,
} from "@colorado-startups/post-quantum-encrypted-logins/webauthn";
import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

import { LOGGED_IN_COOKIE_NAME, SESSION_COOKIE_NAME } from "../../../worker/lib/auth";
import {
  decryptMemberSecret,
  encryptMemberSecret,
  isPostQuantumWebCryptoSupported,
  PQ_KEM_KID_V1,
  PQ_KEM_KID_V2,
  parseEnvelopeHeader,
  rotateMemberSecret,
} from "../../../worker/lib/pq-crypto";
import { handle as handleDeleteAccount } from "../../../worker/routes/account/delete";
import { handle as handleExport } from "../../../worker/routes/account/export";
import { handle as handleLogin } from "../../../worker/routes/auth/login";
import {
  handleAuthenticateOptions,
  handleAuthenticateVerify,
  handleDelete,
  handleList,
  handleRegisterOptions,
  handleRegisterVerify,
  handleRename,
  purgeExpiredWebAuthnChallenges,
} from "../../../worker/routes/auth/passkey";
import { handle as handleSignup } from "../../../worker/routes/auth/signup";
import { resendHandlers } from "../l6/resend-handlers";
import { burstOver } from "../rate-limit";
import { server } from "../server";

const ORIGIN = "https://coloradostartups.org";
const RP_ID = "coloradostartups.org";
const AUTH_LIMIT = 10;
const textEncoder = new TextEncoder();

let ipSeq = 1;
const nextIp = () => `198.51.100.${(ipSeq++ % 240) + 1}`;

function makeReq(
  path: string,
  method: string,
  opts: {
    body?: unknown;
    origin?: string | null;
    secFetchSite?: string | null;
    cookie?: string;
    ip?: string;
    base?: string;
  } = {},
): Request {
  const base = opts.base ?? ORIGIN;
  const headers = new Headers();
  headers.set("CF-Connecting-IP", opts.ip ?? nextIp());
  if (opts.origin !== null) headers.set("Origin", opts.origin ?? base);
  if (opts.secFetchSite !== undefined && opts.secFetchSite !== null) {
    headers.set("Sec-Fetch-Site", opts.secFetchSite);
  }
  if (opts.cookie) headers.set("Cookie", opts.cookie);
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(opts.body);
  }
  return new Request(`${base}${path}`, { method, headers, body });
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

function buildDerFromP1363(p1363: Uint8Array): Uint8Array<ArrayBuffer> {
  const encodeInt = (raw: Uint8Array): number[] => {
    let start = 0;
    while (start < raw.byteLength - 1 && raw[start] === 0) start++;
    const slice = raw.subarray(start);
    const body = (slice[0]! & 0x80) !== 0 ? [0, ...slice] : [...slice];
    return [0x02, body.length, ...body];
  };
  const r = encodeInt(p1363.subarray(0, 32));
  const s = encodeInt(p1363.subarray(32, 64));
  return new Uint8Array([0x30, r.length + s.length, ...r, ...s]);
}

async function generateFixtureAuthenticator(alg: typeof COSE_ALG_ML_DSA_65 | typeof COSE_ALG_ES256) {
  let coseBytes: Uint8Array<ArrayBuffer>;
  let signFn: (data: Uint8Array<ArrayBuffer>) => Promise<Uint8Array<ArrayBuffer>>;

  if (alg === COSE_ALG_ML_DSA_65) {
    const webAlg = ML_DSA_WEBCRYPTO_NAMES[COSE_ALG_ML_DSA_65];
    const keyPair = (await crypto.subtle.generateKey(webAlg as AlgorithmIdentifier, true, [
      "sign",
      "verify",
    ])) as CryptoKeyPair;
    const pub = new Uint8Array(await crypto.subtle.exportKey("raw-public" as "raw", keyPair.publicKey));
    coseBytes = encodeCosePublicKey({ kty: COSE_KTY_AKP, alg, pub });
    signFn = async (data) =>
      new Uint8Array(await crypto.subtle.sign(webAlg as AlgorithmIdentifier, keyPair.privateKey, data));
  } else {
    const keyPair = (await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
    const raw = new Uint8Array(await crypto.subtle.exportKey("raw", keyPair.publicKey));
    coseBytes = encodeCosePublicKey({
      kty: COSE_KTY_EC2,
      alg: COSE_ALG_ES256,
      crv: COSE_CRV_P256,
      x: raw.slice(1, 33),
      y: raw.slice(33, 65),
    });
    signFn = async (data) => {
      const p1363 = new Uint8Array(
        await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keyPair.privateKey, data),
      );
      return buildDerFromP1363(p1363);
    };
  }

  const credentialIdBytes = new Uint8Array(24);
  crypto.getRandomValues(credentialIdBytes);
  const credentialId = bytesToBase64Url(credentialIdBytes);
  const rpIdHash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", textEncoder.encode(RP_ID)),
  );

  async function buildRegistrationResponse(challenge: string, signCount = 1) {
    const clientDataBytes = textEncoder.encode(
      JSON.stringify({
        type: "webauthn.create",
        challenge,
        origin: ORIGIN,
      }),
    );
    const aaguid = new Uint8Array(16);
    const authData = new Uint8Array(
      32 + 1 + 4 + 16 + 2 + credentialIdBytes.byteLength + coseBytes.byteLength,
    );
    authData.set(rpIdHash, 0);
    authData[32] = 0x45; // UP + UV + AT
    new DataView(authData.buffer).setUint32(33, signCount, false);
    authData.set(aaguid, 37);
    new DataView(authData.buffer).setUint16(53, credentialIdBytes.byteLength, false);
    authData.set(credentialIdBytes, 55);
    authData.set(coseBytes, 55 + credentialIdBytes.byteLength);

    const attObj = new Map<string, unknown>([
      ["fmt", "none"],
      ["attStmt", new Map()],
      ["authData", authData],
    ]);
    return {
      id: credentialId,
      rawId: credentialId,
      type: "public-key" as const,
      response: {
        clientDataJSON: bytesToBase64Url(clientDataBytes),
        attestationObject: bytesToBase64Url(encodeCbor(attObj as Map<never, never>)),
        transports: ["internal"],
      },
    };
  }

  async function buildAssertionResponse(challenge: string, signCount: number, userHandle?: string) {
    const clientDataBytes = textEncoder.encode(
      JSON.stringify({
        type: "webauthn.get",
        challenge,
        origin: ORIGIN,
        crossOrigin: false,
      }),
    );
    const authData = new Uint8Array(37);
    authData.set(rpIdHash, 0);
    authData[32] = 0x05; // UP + UV
    new DataView(authData.buffer).setUint32(33, signCount, false);

    const clientDataHash = new Uint8Array(await crypto.subtle.digest("SHA-256", clientDataBytes));
    const signedData = new Uint8Array(authData.byteLength + clientDataHash.byteLength);
    signedData.set(authData, 0);
    signedData.set(clientDataHash, authData.byteLength);
    const signature = await signFn(signedData);

    return {
      id: credentialId,
      rawId: credentialId,
      type: "public-key" as const,
      response: {
        clientDataJSON: bytesToBase64Url(clientDataBytes),
        authenticatorData: bytesToBase64Url(authData),
        signature: bytesToBase64Url(signature),
        ...(userHandle !== undefined ? { userHandle } : {}),
      },
    };
  }

  return { credentialId, buildRegistrationResponse, buildAssertionResponse };
}

async function clearTables() {
  for (const t of [
    "member_passkeys",
    "member_webauthn_challenges",
    "member_totp_factors",
    "member_recovery_codes",
    "member_oauth_identities",
    "member_quests",
    "member_sources",
    "member_preferences",
    "member_auth_tokens",
    "member_sessions",
    "community_members",
    "email_suppressions",
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
}

async function signupMember(
  email: string,
  password = "CorrectHorseBattery123!",
  opts: { verifyEmail?: boolean } = {},
) {
  const res = await runWithCtx((ctx) =>
    handleSignup(
      makeReq("/api/auth/signup", "POST", {
        body: {
          email,
          password,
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
  const body = (await res.json()) as { member: { id: string; email: string } };
  if (opts.verifyEmail !== false) {
    await env.DB.prepare("UPDATE community_members SET email_verified_at = ? WHERE id = ?")
      .bind(new Date().toISOString(), body.member.id)
      .run();
  }
  return { cookie, member: body.member };
}

describe("WEB-1A post-quantum WebCrypto & passkey APIs (workerd)", () => {
  beforeEach(async () => {
    const resend = resendHandlers();
    server.use(...resend.handlers);
    await clearTables();
  });

  it("enables native ML-KEM-768 and ML-DSA-65 WebCrypto and round-trips envelopes inside workerd", async () => {
    expect(isPostQuantumWebCryptoSupported()).toBe(true);

    const k1 = await generateMlKem768KeyPair(true);
    const k2 = await generateMlKem768KeyPair(true);
    const seed1 = await exportMlKem768PrivateSeed(k1.privateKey);
    const seed2 = await exportMlKem768PrivateSeed(k2.privateKey);

    const v1Env = { PQ_KEM_PRIVATE_SEED_V1: seed1 };
    const bothEnv = { PQ_KEM_PRIVATE_SEED_V1: seed1, PQ_KEM_PRIVATE_SEED_V2: seed2 };
    const v2Env = { PQ_KEM_PRIVATE_SEED_V2: seed2 };

    const secret = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(20)));
    const sealed = await encryptMemberSecret(v1Env, "mem_1", "totp_seed", secret);
    expect(parseEnvelopeHeader(sealed)).toEqual({ version: "pqe1", kid: PQ_KEM_KID_V1 });
    expect(await decryptMemberSecret(v1Env, "mem_1", "totp_seed", sealed)).toBe(secret);
    await expect(decryptMemberSecret(v1Env, "mem_2", "totp_seed", sealed)).rejects.toThrow();

    const rotated = await rotateMemberSecret(bothEnv, "mem_1", "totp_seed", sealed);
    expect(parseEnvelopeHeader(rotated)).toEqual({ version: "pqe1", kid: PQ_KEM_KID_V2 });
    expect(await decryptMemberSecret(v2Env, "mem_1", "totp_seed", rotated)).toBe(secret);
  });

  it("registers, lists, renames, authenticates, detects replay, and exports an ML-DSA-65 passkey", async () => {
    const { cookie, member } = await signupMember("pq-founder@example.org");

    const regOptsRes = await handleRegisterOptions(
      makeReq("/api/auth/passkey/register/options", "POST", { body: {}, cookie }),
      env,
    );
    expect(regOptsRes.status).toBe(200);
    const { options: regOpts } = (await regOptsRes.json()) as {
      options: {
        challenge: string;
        rp: { id: string };
        pubKeyCredParams: Array<{ alg: number }>;
        authenticatorSelection: { residentKey: string; requireResidentKey: boolean };
      };
    };
    expect(regOpts.rp.id).toBe(RP_ID);
    expect(regOpts.pubKeyCredParams.map((p) => p.alg)).toEqual([-49, -48, -50, -8, -7]);
    expect(regOpts.authenticatorSelection.residentKey).toBe("required");
    expect(regOpts.authenticatorSelection.requireResidentKey).toBe(true);

    const authn = await generateFixtureAuthenticator(COSE_ALG_ML_DSA_65);
    const regPayload = await authn.buildRegistrationResponse(regOpts.challenge, 1);

    const regVerifyRes = await handleRegisterVerify(
      makeReq("/api/auth/passkey/register/verify", "POST", {
        body: { challenge: regOpts.challenge, response: regPayload, nickname: "  MacBook\nTouch ID  " },
        cookie,
      }),
      env,
    );
    expect(regVerifyRes.status).toBe(201);
    expect(await regVerifyRes.json()).toMatchObject({
      ok: true,
      credential_id: authn.credentialId,
      cose_alg: COSE_ALG_ML_DSA_65,
      post_quantum: true,
      nickname: "MacBook Touch ID",
    });

    // Replaying the same registration challenge fails.
    const replayReg = await handleRegisterVerify(
      makeReq("/api/auth/passkey/register/verify", "POST", {
        body: { challenge: regOpts.challenge, response: regPayload },
        cookie,
      }),
      env,
    );
    expect(replayReg.status).toBe(400);

    // Registering again with the same credential ID returns 409 conflict.
    const secondOpts = (await (
      await handleRegisterOptions(makeReq("/api/auth/passkey/register/options", "POST", { cookie }), env)
    ).json()) as { options: { challenge: string; excludeCredentials?: Array<{ id: string }> } };
    expect(secondOpts.options.excludeCredentials?.map((c) => c.id)).toEqual([authn.credentialId]);
    const dupRes = await handleRegisterVerify(
      makeReq("/api/auth/passkey/register/verify", "POST", {
        body: {
          challenge: secondOpts.options.challenge,
          response: await authn.buildRegistrationResponse(secondOpts.options.challenge, 1),
        },
        cookie,
      }),
      env,
    );
    expect(dupRes.status).toBe(409);

    // List omits public_key_cose and sign_count.
    const listRes = await handleList(makeReq("/api/auth/passkey/list", "GET", { cookie }), env);
    expect(listRes.status).toBe(200);
    const listText = await listRes.text();
    expect(listText).not.toContain("public_key_cose");
    expect(listText).not.toContain("sign_count");
    const listJson = JSON.parse(listText) as {
      passkeys: Array<{ nickname: string; post_quantum: boolean }>;
      rp_id: string | null;
      user_id: string;
    };
    expect(listJson.passkeys).toHaveLength(1);
    expect(listJson.passkeys[0]).toMatchObject({ nickname: "MacBook Touch ID", post_quantum: true });
    expect(listJson.rp_id).toBe("coloradostartups.org");
    expect(listJson.user_id).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(listJson.user_id.length % 4).not.toBe(1);

    // Rename updates nickname.
    const renameRes = await handleRename(
      makeReq("/api/auth/passkey/rename", "PATCH", {
        body: { credential_id: authn.credentialId, nickname: "Primary Passkey" },
        cookie,
      }),
      env,
    );
    expect(renameRes.status).toBe(200);
    expect(await renameRes.json()).toEqual({
      ok: true,
      credential_id: authn.credentialId,
      nickname: "Primary Passkey",
    });

    // Authenticate rejects mismatched userHandle when present.
    const wrongHandleOpts = (await (
      await handleAuthenticateOptions(makeReq("/api/auth/passkey/authenticate/options", "POST", {}), env)
    ).json()) as { options: { challenge: string } };
    const wrongHandleRes = await handleAuthenticateVerify(
      makeReq("/api/auth/passkey/authenticate/verify", "POST", {
        body: {
          challenge: wrongHandleOpts.options.challenge,
          response: await authn.buildAssertionResponse(
            wrongHandleOpts.options.challenge,
            2,
            bytesToBase64Url(textEncoder.encode("different-member-id")),
          ),
        },
      }),
      env,
    );
    expect(wrongHandleRes.status).toBe(401);
    expect(await wrongHandleRes.json()).toEqual({ error: "invalid_credentials" });

    // Authenticate rejects a challenge issued on a different allowed origin (www vs apex).
    const wwwOpts = (await (
      await handleAuthenticateOptions(
        makeReq("/api/auth/passkey/authenticate/options", "POST", {
          base: "https://www.coloradostartups.org",
          origin: "https://www.coloradostartups.org",
          body: {},
        }),
        env,
      )
    ).json()) as { options: { challenge: string } };
    const crossHostRes = await handleAuthenticateVerify(
      makeReq("/api/auth/passkey/authenticate/verify", "POST", {
        body: {
          challenge: wwwOpts.options.challenge,
          response: await authn.buildAssertionResponse(wwwOpts.options.challenge, 2),
        },
      }),
      env,
    );
    expect(crossHostRes.status).toBe(400);
    expect(await crossHostRes.json()).toEqual({ error: "invalid_challenge" });

    // Authenticate (no session cookie) with matching userHandle.
    const authOptsRes = await handleAuthenticateOptions(
      makeReq("/api/auth/passkey/authenticate/options", "POST", {}),
      env,
    );
    expect(authOptsRes.status).toBe(200);
    const { options: authOpts } = (await authOptsRes.json()) as { options: { challenge: string } };
    const authVerifyRes = await handleAuthenticateVerify(
      makeReq("/api/auth/passkey/authenticate/verify", "POST", {
        body: {
          challenge: authOpts.challenge,
          response: await authn.buildAssertionResponse(
            authOpts.challenge,
            2,
            bytesToBase64Url(textEncoder.encode(member.id)),
          ),
        },
      }),
      env,
    );
    expect(authVerifyRes.status).toBe(200);
    expect(await authVerifyRes.json()).toMatchObject({
      ok: true,
      mode: "passkey",
      member: { id: member.id },
      cose_alg: COSE_ALG_ML_DSA_65,
      post_quantum: true,
    });
    const setCookies = getSetCookies(authVerifyRes);
    expect(setCookies.some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`))).toBe(true);
    expect(setCookies.some((c) => c.startsWith(`${LOGGED_IN_COOKIE_NAME}=1`))).toBe(true);
    for (const c of setCookies) {
      expect(c).not.toMatch(/\bDomain=/i);
    }

    // signCount rollback must be rejected with 401 SIGN_COUNT_REPLAY.
    const replayOpts = (await (
      await handleAuthenticateOptions(makeReq("/api/auth/passkey/authenticate/options", "POST", {}), env)
    ).json()) as { options: { challenge: string } };
    const replayAuth = await handleAuthenticateVerify(
      makeReq("/api/auth/passkey/authenticate/verify", "POST", {
        body: {
          challenge: replayOpts.options.challenge,
          response: await authn.buildAssertionResponse(replayOpts.options.challenge, 2),
        },
      }),
      env,
    );
    expect(replayAuth.status).toBe(401);
    expect(await replayAuth.json()).toEqual({ error: "SIGN_COUNT_REPLAY" });

    // Account export includes safe passkey metadata without public_key_cose or sign_count.
    const exportRes = await handleExport(makeReq("/api/account/export", "GET", { cookie }), env);
    expect(exportRes.status).toBe(200);
    const exportText = await exportRes.text();
    expect(exportText).not.toContain("public_key_cose");
    expect(exportText).not.toContain("sign_count");
    const exportJson = JSON.parse(exportText) as {
      passkeys: Array<{
        nickname: string;
        post_quantum: boolean;
        transports: string[];
        backup_eligible: boolean;
        backup_state: boolean;
      }>;
    };
    expect(exportJson.passkeys).toHaveLength(1);
    expect(exportJson.passkeys[0]).toMatchObject({
      nickname: "Primary Passkey",
      post_quantum: true,
      transports: ["internal"],
      backup_eligible: false,
      backup_state: false,
    });

    // Existing password login continues to work untouched.
    const pwLogin = await runWithCtx((ctx) =>
      handleLogin(
        makeReq("/api/auth/login", "POST", {
          body: { email: "pq-founder@example.org", password: "CorrectHorseBattery123!" },
        }),
        env,
        ctx,
      ),
    );
    expect(pwLogin.status).toBe(200);

    // Account deletion cascades passkeys and challenges.
    const delAccount = await handleDeleteAccount(
      makeReq("/api/account/delete", "POST", { body: {}, cookie }),
      env,
    );
    expect(delAccount.status).toBe(200);
    const remainingKeys = await env.DB.prepare("SELECT COUNT(*) AS n FROM member_passkeys").first<{ n: number }>();
    const remainingChallenges = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM member_webauthn_challenges WHERE member_id = ?",
    )
      .bind(member.id)
      .first<{ n: number }>();
    expect(remainingKeys?.n).toBe(0);
    expect(remainingChallenges?.n).toBe(0);
  });

  it("prevents cross-member challenge burn, enforces require_post_quantum, blocks unverified enrollment, and guards last login method", async () => {
    const unverified = await signupMember("unverified@example.org", "CorrectHorseBattery123!", {
      verifyEmail: false,
    });
    const unvOpts = await handleRegisterOptions(
      makeReq("/api/auth/passkey/register/options", "POST", { body: {}, cookie: unverified.cookie }),
      env,
    );
    expect(unvOpts.status).toBe(403);
    expect(await unvOpts.json()).toEqual({ error: "email_unverified" });

    const unvVerify = await handleRegisterVerify(
      makeReq("/api/auth/passkey/register/verify", "POST", { body: {}, cookie: unverified.cookie }),
      env,
    );
    expect(unvVerify.status).toBe(403);
    expect(await unvVerify.json()).toEqual({ error: "email_unverified" });

    const owner = await signupMember("owner@example.org");
    const other = await signupMember("other@example.org");

    const ownerOpts = (await (
      await handleRegisterOptions(
        makeReq("/api/auth/passkey/register/options", "POST", { body: {}, cookie: owner.cookie }),
        env,
      )
    ).json()) as { options: { challenge: string } };

    const es256 = await generateFixtureAuthenticator(COSE_ALG_ES256);
    const regResp = await es256.buildRegistrationResponse(ownerOpts.options.challenge, 1);

    const crossBurn = await handleRegisterVerify(
      makeReq("/api/auth/passkey/register/verify", "POST", {
        body: { challenge: ownerOpts.options.challenge, response: regResp },
        cookie: other.cookie,
      }),
      env,
    );
    expect(crossBurn.status).toBe(400);

    // Owner's challenge remains valid and registers ES256 fallback passkey.
    const ownerOk = await handleRegisterVerify(
      makeReq("/api/auth/passkey/register/verify", "POST", {
        body: { challenge: ownerOpts.options.challenge, response: regResp },
        cookie: owner.cookie,
      }),
      env,
    );
    expect(ownerOk.status).toBe(201);
    expect(await ownerOk.json()).toMatchObject({ ok: true, cose_alg: COSE_ALG_ES256, post_quantum: false });

    // Authentication with require_post_quantum rejects ES256 passkey.
    const pqOpts = (await (
      await handleAuthenticateOptions(
        makeReq("/api/auth/passkey/authenticate/options", "POST", {
          body: { require_post_quantum: true },
        }),
        env,
      )
    ).json()) as { options: { challenge: string } };
    const pqReject = await handleAuthenticateVerify(
      makeReq("/api/auth/passkey/authenticate/verify", "POST", {
        body: {
          challenge: pqOpts.options.challenge,
          response: await es256.buildAssertionResponse(pqOpts.options.challenge, 2),
        },
      }),
      env,
    );
    expect(pqReject.status).toBe(401);
    expect(await pqReject.json()).toEqual({ error: "POST_QUANTUM_REQUIRED" });

    // Other member cannot rename or delete owner's passkey.
    expect(
      (
        await handleRename(
          makeReq("/api/auth/passkey/rename", "PATCH", {
            body: { credential_id: es256.credentialId, nickname: "Stolen" },
            cookie: other.cookie,
          }),
          env,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await handleDelete(
          makeReq("/api/auth/passkey/delete", "POST", {
            body: { credential_id: es256.credentialId },
            cookie: other.cookie,
          }),
          env,
        )
      ).status,
    ).toBe(404);

    // Strip password and email verification so the passkey is the sole login method.
    await env.DB.prepare(
      "UPDATE community_members SET password_hash = NULL, email_verified_at = NULL WHERE id = ?",
    )
      .bind(owner.member.id)
      .run();
    const blockedDelete = await handleDelete(
      makeReq("/api/auth/passkey/delete", "POST", {
        body: { credential_id: es256.credentialId },
        cookie: owner.cookie,
      }),
      env,
    );
    expect(blockedDelete.status).toBe(409);
    expect(await blockedDelete.json()).toEqual({ error: "last_login_method" });

    // Restoring password allows deleting the passkey.
    await env.DB.prepare("UPDATE community_members SET password_hash = 'set' WHERE id = ?")
      .bind(owner.member.id)
      .run();
    const okDelete = await handleDelete(
      makeReq("/api/auth/passkey/delete", "POST", {
        body: { credential_id: es256.credentialId },
        cookie: owner.cookie,
      }),
      env,
    );
    expect(okDelete.status).toBe(200);
    expect(await okDelete.json()).toEqual({ ok: true, deleted: es256.credentialId });
  });

  it("enforces CSRF, guild host isolation, AUTH_RATE_LIMIT, and challenge retention purge", async () => {
    const { cookie } = await signupMember("guards@example.org");

    // Cross-origin and missing Origin rejected with 403 on mutating routes.
    for (const [fn, path, method] of [
      [handleRegisterOptions, "/api/auth/passkey/register/options", "POST"],
      [handleRegisterVerify, "/api/auth/passkey/register/verify", "POST"],
      [handleAuthenticateOptions, "/api/auth/passkey/authenticate/options", "POST"],
      [handleAuthenticateVerify, "/api/auth/passkey/authenticate/verify", "POST"],
      [handleRename, "/api/auth/passkey/rename", "PATCH"],
      [handleDelete, "/api/auth/passkey/delete", "POST"],
    ] as const) {
      const noOrigin = await fn(makeReq(path, method, { origin: null, cookie, body: {} }), env);
      expect(noOrigin.status, `${path} missing Origin`).toBe(403);
      const crossOrigin = await fn(
        makeReq(path, method, { origin: "https://evil.example", cookie, body: {} }),
        env,
      );
      expect(crossOrigin.status, `${path} cross-origin`).toBe(403);
    }

    // Guild host is explicitly rejected with 403.
    const guildRes = await handleAuthenticateOptions(
      makeReq("/api/auth/passkey/authenticate/options", "POST", {
        base: "https://guild.coloradostartups.org",
        origin: "https://guild.coloradostartups.org",
        body: {},
      }),
      env,
    );
    expect(guildRes.status).toBe(403);

    // AUTH_RATE_LIMIT triggers 429 with Retry-After: 60.
    const ip = nextIp();
    let limitedRes: Response | null = null;
    for (let i = 0; i < burstOver(AUTH_LIMIT); i++) {
      const res = await handleAuthenticateOptions(
        makeReq("/api/auth/passkey/authenticate/options", "POST", { ip, body: {} }),
        env,
      );
      if (res.status === 429) {
        limitedRes = res;
        break;
      }
    }
    expect(limitedRes).not.toBeNull();
    expect(limitedRes?.headers.get("Retry-After")).toBe("60");

    // purgeExpiredWebAuthnChallenges deletes only expired rows.
    await env.DB.prepare("DELETE FROM member_webauthn_challenges").run();
    const now = new Date("2026-12-25T20:00:00.000Z");
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO member_webauthn_challenges
           (challenge_hash, member_id, ceremony, rp_id, expected_origin, require_post_quantum, expires_at, created_at)
         VALUES ('expired_hash', NULL, 'authentication', ?, ?, 0, '2026-12-25T19:00:00.000Z', '2026-12-25T18:55:00.000Z')`,
      ).bind(RP_ID, ORIGIN),
      env.DB.prepare(
        `INSERT INTO member_webauthn_challenges
           (challenge_hash, member_id, ceremony, rp_id, expected_origin, require_post_quantum, expires_at, created_at)
         VALUES ('live_hash', NULL, 'authentication', ?, ?, 0, '2026-12-25T20:05:00.000Z', '2026-12-25T20:00:00.000Z')`,
      ).bind(RP_ID, ORIGIN),
    ]);
    const deleted = await purgeExpiredWebAuthnChallenges(env.DB, now);
    expect(deleted).toBe(1);
    const left = await env.DB.prepare("SELECT challenge_hash FROM member_webauthn_challenges").all<{
      challenge_hash: string;
    }>();
    expect(left.results?.map((r) => r.challenge_hash)).toEqual(["live_hash"]);
  });
});
