import { readFileSync } from "node:fs";
import path from "node:path";

import { isIsolatedTenantTable } from "@colorado-startups/post-quantum-encrypted-logins/cloudflare-d1";
import {
  bytesToBase64Url,
  exportMlDsa65PrivateSeed,
  exportMlKem768PrivateSeed,
  generateMlDsa65KeyPair,
  generateMlKem768KeyPair,
  ISOLATED_TENANT_TABLES,
} from "@colorado-startups/post-quantum-encrypted-logins/core";
import { describe, expect, it } from "vitest";

import { resolveVerifiedMemberIssuer } from "../../../worker/lib/auth";
import {
  buildMemberSecretAad,
  decryptMemberSecret,
  encryptMemberSecret,
  isPostQuantumWebCryptoSupported,
  loadHmacV1Keys,
  loadMlDsa65Keyring,
  loadMlKem768Keyring,
  parseEnvelopeHeader,
  PQ_DSA_KID_V1,
  PQ_DSA_KID_V2,
  PQ_KEM_KID_V1,
  PQ_KEM_KID_V2,
  rotateMemberSecret,
  VERIFIED_SESSION_HMAC_KID_V1,
  VERIFIED_SESSION_HMAC_KID_V2,
} from "../../../worker/lib/pq-crypto";
import { resolvePasskeyRp } from "../../../worker/routes/auth/passkey";

const MIGRATION_PATH = path.resolve(
  import.meta.dirname,
  "../../../migrations/2000_member_mfa_passkeys.sql",
);

describe("pq-crypto helper (Node unit)", () => {
  it("reports post-quantum WebCrypto support on Node >= 26", () => {
    expect(isPostQuantumWebCryptoSupported()).toBe(true);
  });

  it("formats member secret AAD matching TOTP SDK convention and rejects invalid inputs", () => {
    expect(buildMemberSecretAad("member-123", "totp_seed")).toBe("member:member-123:totp_seed");
    expect(() => buildMemberSecretAad("", "totp_seed")).toThrow();
    expect(() => buildMemberSecretAad("bad:id", "totp_seed")).toThrow();
    expect(() => buildMemberSecretAad("has space", "totp_seed")).toThrow();
    expect(() => buildMemberSecretAad("a".repeat(129), "totp_seed")).toThrow();
    expect(() => buildMemberSecretAad("member-123", "BAD-PURPOSE")).toThrow();
    expect(() => buildMemberSecretAad("member-123", "")).toThrow();
  });

  it("returns null when no seeds are configured and rejects mismatched PQ_KEM_ACTIVE_KID", async () => {
    expect(await loadMlKem768Keyring({})).toBeNull();
    const pair = await generateMlKem768KeyPair(true);
    const seed1 = await exportMlKem768PrivateSeed(pair.privateKey);
    await expect(
      loadMlKem768Keyring({ PQ_KEM_PRIVATE_SEED_V1: seed1, PQ_KEM_ACTIVE_KID: "kem-v9" }),
    ).rejects.toThrow(/PQ_KEM_ACTIVE_KID/);
  });

  it("defaults active kid to v2 when both v1 and v2 seeds are present and respects explicit override", async () => {
    const k1 = await generateMlKem768KeyPair(true);
    const k2 = await generateMlKem768KeyPair(true);
    const seed1 = await exportMlKem768PrivateSeed(k1.privateKey);
    const seed2 = await exportMlKem768PrivateSeed(k2.privateKey);

    const onlyV1 = await loadMlKem768Keyring({ PQ_KEM_PRIVATE_SEED_V1: seed1 });
    expect(onlyV1?.activeRecipient.kid).toBe(PQ_KEM_KID_V1);

    const bothDefault = await loadMlKem768Keyring({
      PQ_KEM_PRIVATE_SEED_V1: seed1,
      PQ_KEM_PRIVATE_SEED_V2: seed2,
    });
    expect(bothDefault?.activeRecipient.kid).toBe(PQ_KEM_KID_V2);
    expect(bothDefault?.decryptionKeys.map((k) => k.kid)).toEqual([PQ_KEM_KID_V1, PQ_KEM_KID_V2]);

    const explicitV1 = await loadMlKem768Keyring({
      PQ_KEM_PRIVATE_SEED_V1: seed1,
      PQ_KEM_PRIVATE_SEED_V2: seed2,
      PQ_KEM_ACTIVE_KID: PQ_KEM_KID_V1,
    });
    expect(explicitV1?.activeRecipient.kid).toBe(PQ_KEM_KID_V1);
  });

  it("encrypts, decrypts, rotates ML-KEM-768 envelopes, and rejects AAD/ciphertext tampering", async () => {
    const k1 = await generateMlKem768KeyPair(true);
    const k2 = await generateMlKem768KeyPair(true);
    const seed1 = await exportMlKem768PrivateSeed(k1.privateKey);
    const seed2 = await exportMlKem768PrivateSeed(k2.privateKey);

    const v1Env = { PQ_KEM_PRIVATE_SEED_V1: seed1 };
    const rotateEnv = { PQ_KEM_PRIVATE_SEED_V1: seed1, PQ_KEM_PRIVATE_SEED_V2: seed2 };
    const v2OnlyEnv = { PQ_KEM_PRIVATE_SEED_V2: seed2 };

    const plaintext = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(20)));
    const env1 = await encryptMemberSecret(v1Env, "m_1", "totp_seed", plaintext);
    expect(parseEnvelopeHeader(env1)).toEqual({ version: "pqe1", kid: PQ_KEM_KID_V1 });
    expect(await decryptMemberSecret(v1Env, "m_1", "totp_seed", env1)).toBe(plaintext);

    // Cross-member and cross-purpose AAD mismatch must fail.
    await expect(decryptMemberSecret(v1Env, "m_2", "totp_seed", env1)).rejects.toThrow();
    await expect(decryptMemberSecret(v1Env, "m_1", "other_secret", env1)).rejects.toThrow();

    // Tampered ciphertext must fail.
    const parts = env1.split(".");
    const last = parts[4]!;
    parts[4] = `${last.slice(0, -1)}${last.at(-1) === "A" ? "B" : "A"}`;
    await expect(decryptMemberSecret(v1Env, "m_1", "totp_seed", parts.join("."))).rejects.toThrow();

    // Rotate from kem-v1 to kem-v2 and decrypt with only v2 loaded.
    const env2 = await rotateMemberSecret(rotateEnv, "m_1", "totp_seed", env1);
    expect(parseEnvelopeHeader(env2)).toEqual({ version: "pqe1", kid: PQ_KEM_KID_V2 });
    expect(await decryptMemberSecret(v2OnlyEnv, "m_1", "totp_seed", env2)).toBe(plaintext);
  });
});

describe("resolvePasskeyRp allowlist", () => {
  it("allows production, staging workers.dev, and loopback dev origins", () => {
    expect(resolvePasskeyRp(new Request("https://coloradostartups.org/api/auth/passkey/register/options"))).toEqual({
      rpId: "coloradostartups.org",
      expectedOrigin: "https://coloradostartups.org",
    });
    expect(resolvePasskeyRp(new Request("https://www.coloradostartups.org/api/auth/passkey/register/options"))).toEqual({
      rpId: "coloradostartups.org",
      expectedOrigin: "https://www.coloradostartups.org",
    });
    expect(
      resolvePasskeyRp(
        new Request("https://coloradostartups-site-staging.example.workers.dev/api/auth/passkey/authenticate/options"),
      ),
    ).toEqual({
      rpId: "coloradostartups-site-staging.example.workers.dev",
      expectedOrigin: "https://coloradostartups-site-staging.example.workers.dev",
    });
    expect(resolvePasskeyRp(new Request("http://localhost:4321/api/auth/passkey/register/options"))).toEqual({
      rpId: "localhost",
      expectedOrigin: "http://localhost:4321",
    });
    expect(resolvePasskeyRp(new Request("http://127.0.0.1:8787/api/auth/passkey/register/options"))).toEqual({
      rpId: "127.0.0.1",
      expectedOrigin: "http://127.0.0.1:8787",
    });
  });

  it("blocks guild subdomain and untrusted hosts", () => {
    expect(resolvePasskeyRp(new Request("https://guild.coloradostartups.org/api/auth/passkey/register/options"))).toBeNull();
    expect(resolvePasskeyRp(new Request("http://coloradostartups.org/api/auth/passkey/register/options"))).toBeNull();
    expect(resolvePasskeyRp(new Request("https://evil.example/api/auth/passkey/register/options"))).toBeNull();
    expect(resolvePasskeyRp(new Request("https://other-worker.example.workers.dev/api/auth/passkey/register/options"))).toBeNull();
  });
});

describe("ML-DSA-65 keyring & issuer allowlist (WEB-3B)", () => {
  it("returns null when no DSA seeds are configured and rejects mismatched PQ_DSA_ACTIVE_KID", async () => {
    expect(await loadMlDsa65Keyring({})).toBeNull();
    const pair = await generateMlDsa65KeyPair(true);
    const seed1 = await exportMlDsa65PrivateSeed(pair.privateKey);
    await expect(
      loadMlDsa65Keyring({ PQ_DSA_PRIVATE_SEED_V1: seed1, PQ_DSA_ACTIVE_KID: "dsa-v9" }),
    ).rejects.toThrow(/PQ_DSA_ACTIVE_KID/);
  });

  it("defaults active kid to dsa-v2, respects override, and isolates HMAC keys from PASSWORD_PEPPER", async () => {
    const k1 = await generateMlDsa65KeyPair(true);
    const k2 = await generateMlDsa65KeyPair(true);
    const seed1 = await exportMlDsa65PrivateSeed(k1.privateKey);
    const seed2 = await exportMlDsa65PrivateSeed(k2.privateKey);

    const onlyV1 = await loadMlDsa65Keyring({ PQ_DSA_PRIVATE_SEED_V1: seed1 });
    expect(onlyV1?.active.kid).toBe(PQ_DSA_KID_V1);
    expect(onlyV1?.verifyKeys.map((k) => k.kid)).toEqual([PQ_DSA_KID_V1]);
    expect(onlyV1?.hmacV1Keys).toBeUndefined();

    const both = await loadMlDsa65Keyring({
      PQ_DSA_PRIVATE_SEED_V1: seed1,
      PQ_DSA_PRIVATE_SEED_V2: seed2,
      VERIFIED_SESSION_HMAC_SECRET_V1: "hmac-test-one",
      VERIFIED_SESSION_HMAC_SECRET_V2: "hmac-test-two",
    });
    expect(both?.active.kid).toBe(PQ_DSA_KID_V2);
    expect(both?.verifyKeys.map((k) => k.kid)).toEqual([PQ_DSA_KID_V2, PQ_DSA_KID_V1]);
    expect(both?.hmacV1Keys?.map((k) => k.kid)).toEqual([
      VERIFIED_SESSION_HMAC_KID_V1,
      VERIFIED_SESSION_HMAC_KID_V2,
    ]);

    const override = await loadMlDsa65Keyring({
      PQ_DSA_PRIVATE_SEED_V1: seed1,
      PQ_DSA_PRIVATE_SEED_V2: seed2,
      PQ_DSA_ACTIVE_KID: PQ_DSA_KID_V1,
    });
    expect(override?.active.kid).toBe(PQ_DSA_KID_V1);

    expect(loadHmacV1Keys({})).toEqual([]);
    expect(loadHmacV1Keys({ VERIFIED_SESSION_HMAC_SECRET_V1: "  " })).toEqual([]);
    // Never falls back to PASSWORD_PEPPER even if passed via an untyped object.
    expect(
      loadHmacV1Keys({ PASSWORD_PEPPER: "should-never-be-read" } as Parameters<
        typeof loadHmacV1Keys
      >[0]),
    ).toEqual([]);
  });

  it("allows production, staging workers.dev, and loopback issuers while blocking guild and untrusted hosts", () => {
    expect(
      resolveVerifiedMemberIssuer(
        new Request("https://coloradostartups.org/api/auth/verified-member-token"),
      ),
    ).toBe("https://coloradostartups.org");
    expect(
      resolveVerifiedMemberIssuer(
        new Request("https://www.coloradostartups.org/api/auth/verified-member-token"),
      ),
    ).toBe("https://coloradostartups.org");
    expect(
      resolveVerifiedMemberIssuer(
        new Request("https://coloradostartups-site-staging.acct.workers.dev/api/auth/verified-member-token"),
      ),
    ).toBe("https://coloradostartups-site-staging.acct.workers.dev");
    expect(
      resolveVerifiedMemberIssuer(new Request("http://localhost:4321/api/auth/verified-member-token")),
    ).toBe("http://localhost:4321");
    expect(
      resolveVerifiedMemberIssuer(new Request("http://127.0.0.1:8787/api/auth/verified-member-token")),
    ).toBe("http://127.0.0.1:8787");

    expect(
      resolveVerifiedMemberIssuer(
        new Request("https://guild.coloradostartups.org/api/auth/verified-member-token"),
      ),
    ).toBeNull();
    expect(
      resolveVerifiedMemberIssuer(
        new Request("http://coloradostartups.org/api/auth/verified-member-token"),
      ),
    ).toBeNull();
    expect(
      resolveVerifiedMemberIssuer(
        new Request("https://evil.example/api/auth/verified-member-token"),
      ),
    ).toBeNull();
    expect(
      resolveVerifiedMemberIssuer(
        new Request("https://other-worker.acct.workers.dev/api/auth/verified-member-token"),
      ),
    ).toBeNull();
  });
});

describe("2000_member_mfa_passkeys.sql schema invariants", () => {
  const sql = readFileSync(MIGRATION_PATH, "utf8");
  const code = sql.replace(/--[^\n]*/g, "");

  it("defines all four MFA/passkey tables with ON DELETE CASCADE and zero founders_waitlist coupling", () => {
    for (const table of [
      "member_passkeys",
      "member_webauthn_challenges",
      "member_totp_factors",
      "member_recovery_codes",
    ]) {
      expect(code).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
    }
    expect(code.match(/REFERENCES community_members\(id\) ON DELETE CASCADE/g)).toHaveLength(4);
    expect(code).not.toMatch(/founders_waitlist/i);
  });

  it("keeps founders_waitlist strictly isolated in the published SDK", () => {
    expect(ISOLATED_TENANT_TABLES).toContain("founders_waitlist");
    expect(isIsolatedTenantTable("founders_waitlist")).toBe(true);
    expect(isIsolatedTenantTable("community_members")).toBe(false);
  });
});
