import {
  exportMlKem768PrivateSeed,
  generateMlKem768KeyPair,
} from "@colorado-startups/post-quantum-encrypted-logins/core";
import {
  enrollEncryptedTotp,
  generateRecoveryCodes,
  generateTotpCode,
  generateTotpSecret,
  hashRecoveryCode,
  normalizeRecoveryCode,
  rotateEncryptedTotp,
  verifyEncryptedTotp,
  verifyTotpCode,
} from "@colorado-startups/post-quantum-encrypted-logins/totp";
import { describe, expect, it } from "vitest";

import {
  buildClearMfaPendingCookie,
  buildMfaPendingCookie,
  MFA_COOKIE_PATH,
  MFA_PENDING_COOKIE,
  MFA_PENDING_TTL_SECONDS,
  TOTP_WINDOW_SKEW,
} from "../../../worker/lib/mfa";
import {
  loadMlKem768Keyring,
  parseEnvelopeHeader,
  PQ_KEM_KID_V1,
  PQ_KEM_KID_V2,
} from "../../../worker/lib/pq-crypto";

describe("TOTP & recovery-code helpers (Node unit)", () => {
  it("accepts +/-1 window skew, rejects +/-2 steps, and blocks same/backward-step replay", async () => {
    const secret = generateTotpSecret(20);
    const baseTs = 1_766_664_015; // mid-step (15s into a 30s window)

    const codePrev2 = (await generateTotpCode(secret.base32, { timestampSeconds: baseTs - 60 })).code;
    const codePrev1 = (await generateTotpCode(secret.base32, { timestampSeconds: baseTs - 30 })).code;
    const codeCurr = await generateTotpCode(secret.base32, { timestampSeconds: baseTs });
    const codeNext1 = (await generateTotpCode(secret.base32, { timestampSeconds: baseTs + 30 })).code;
    const codeNext2 = (await generateTotpCode(secret.base32, { timestampSeconds: baseTs + 60 })).code;

    // Skew tolerance within +/-1 step.
    const prev1Res = await verifyTotpCode(secret.base32, codePrev1, {
      timestampSeconds: baseTs,
      window: TOTP_WINDOW_SKEW,
    });
    expect(prev1Res).toEqual({ valid: true, matchedStep: codeCurr.step - 1 });

    const currRes = await verifyTotpCode(secret.base32, ` ${codeCurr.code.slice(0, 3)} ${codeCurr.code.slice(3)} `, {
      timestampSeconds: baseTs,
      window: TOTP_WINDOW_SKEW,
    });
    expect(currRes).toEqual({ valid: true, matchedStep: codeCurr.step });

    const next1Res = await verifyTotpCode(secret.base32, codeNext1, {
      timestampSeconds: baseTs,
      window: TOTP_WINDOW_SKEW,
    });
    expect(next1Res).toEqual({ valid: true, matchedStep: codeCurr.step + 1 });

    // Outside +/-1 step rejected.
    expect(
      await verifyTotpCode(secret.base32, codePrev2, {
        timestampSeconds: baseTs,
        window: TOTP_WINDOW_SKEW,
      }),
    ).toEqual({ valid: false, matchedStep: null });
    expect(
      await verifyTotpCode(secret.base32, codeNext2, {
        timestampSeconds: baseTs,
        window: TOTP_WINDOW_SKEW,
      }),
    ).toEqual({ valid: false, matchedStep: null });

    // Same-step and backward-step replay rejected.
    expect(
      await verifyTotpCode(secret.base32, codeCurr.code, {
        timestampSeconds: baseTs,
        window: TOTP_WINDOW_SKEW,
        lastUsedStep: codeCurr.step,
      }),
    ).toEqual({ valid: false, matchedStep: null });
    expect(
      await verifyTotpCode(secret.base32, codePrev1, {
        timestampSeconds: baseTs,
        window: TOTP_WINDOW_SKEW,
        lastUsedStep: codeCurr.step,
      }),
    ).toEqual({ valid: false, matchedStep: null });

    // Forward step still accepted after current step was consumed.
    expect(
      await verifyTotpCode(secret.base32, codeNext1, {
        timestampSeconds: baseTs,
        window: TOTP_WINDOW_SKEW,
        lastUsedStep: codeCurr.step,
      }),
    ).toEqual({ valid: true, matchedStep: codeCurr.step + 1 });

    // Invalid formats rejected.
    expect(await verifyTotpCode(secret.base32, "12345", { timestampSeconds: baseTs })).toEqual({
      valid: false,
      matchedStep: null,
    });
    expect(await verifyTotpCode(secret.base32, "abcdef", { timestampSeconds: baseTs })).toEqual({
      valid: false,
      matchedStep: null,
    });
  });

  it("round-trips and rotates ML-KEM-768 encrypted TOTP envelopes and blocks cross-member AAD", async () => {
    const k1 = await generateMlKem768KeyPair(true);
    const k2 = await generateMlKem768KeyPair(true);
    const seed1 = await exportMlKem768PrivateSeed(k1.privateKey);
    const seed2 = await exportMlKem768PrivateSeed(k2.privateKey);

    const v1Keyring = await loadMlKem768Keyring({ PQ_KEM_PRIVATE_SEED_V1: seed1 });
    const rotateKeyring = await loadMlKem768Keyring({
      PQ_KEM_PRIVATE_SEED_V1: seed1,
      PQ_KEM_PRIVATE_SEED_V2: seed2,
    });
    const v2OnlyKeyring = await loadMlKem768Keyring({ PQ_KEM_PRIVATE_SEED_V2: seed2 });
    expect(v1Keyring).not.toBeNull();
    expect(rotateKeyring).not.toBeNull();
    expect(v2OnlyKeyring).not.toBeNull();

    const enrolled = await enrollEncryptedTotp({
      memberId: "mem-alpha",
      accountName: "founder@example.org",
      issuer: "Colorado Startups",
      recipient: v1Keyring!.activeRecipient,
    });
    expect(parseEnvelopeHeader(enrolled.encryptedSecret)).toEqual({
      version: "pqe1",
      kid: PQ_KEM_KID_V1,
    });

    const ts = 1_766_664_015;
    const code = (await generateTotpCode(enrolled.secretBase32, { timestampSeconds: ts })).code;

    // Valid under original member.
    expect(
      (
        await verifyEncryptedTotp({
          memberId: "mem-alpha",
          encryptedSecret: enrolled.encryptedSecret,
          code,
          keyring: v1Keyring!.decryptionKeys,
          timestampSeconds: ts,
        })
      ).valid,
    ).toBe(true);

    // Fails under another member (AAD mismatch).
    expect(
      (
        await verifyEncryptedTotp({
          memberId: "mem-beta",
          encryptedSecret: enrolled.encryptedSecret,
          code,
          keyring: v1Keyring!.decryptionKeys,
          timestampSeconds: ts,
        })
      ).valid,
    ).toBe(false);

    // Rotate from kem-v1 to kem-v2 and verify with only v2 loaded.
    const rotated = await rotateEncryptedTotp({
      memberId: "mem-alpha",
      encryptedSecret: enrolled.encryptedSecret,
      keyring: rotateKeyring!.decryptionKeys,
      newRecipient: rotateKeyring!.activeRecipient,
    });
    expect(parseEnvelopeHeader(rotated)).toEqual({
      version: "pqe1",
      kid: PQ_KEM_KID_V2,
    });
    expect(
      (
        await verifyEncryptedTotp({
          memberId: "mem-alpha",
          encryptedSecret: rotated,
          code,
          keyring: v2OnlyKeyring!.decryptionKeys,
          timestampSeconds: ts,
        })
      ).valid,
    ).toBe(true);
  });

  it("generates unambiguous recovery codes, normalizes input, and isolates hashes by member", async () => {
    const codes = generateRecoveryCodes(10);
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) {
      expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
    }

    const sample = codes[0]!;
    const pepper = "unit-test-pepper-material";
    const lowered = sample.toLowerCase().replaceAll("-", " ");
    expect(normalizeRecoveryCode(lowered)).toBe(sample.replaceAll("-", ""));

    const hashA = await hashRecoveryCode("mem-a", sample, pepper);
    const hashANormalized = await hashRecoveryCode("mem-a", lowered, pepper);
    const hashB = await hashRecoveryCode("mem-b", sample, pepper);

    expect(hashA).toBe(hashANormalized);
    expect(hashA).not.toBe(hashB);
    expect(hashA).not.toContain(sample);
  });

  it("builds host-only, HttpOnly, Secure, SameSite=Lax pending MFA cookies", () => {
    const cookie = buildMfaPendingCookie("abc.def");
    expect(cookie).toBe(
      `${MFA_PENDING_COOKIE}=abc.def; Path=${MFA_COOKIE_PATH}; HttpOnly; Secure; SameSite=Lax; Max-Age=${MFA_PENDING_TTL_SECONDS}`,
    );
    expect(cookie).not.toMatch(/;\s*Domain=/i);

    const cleared = buildClearMfaPendingCookie();
    expect(cleared).toBe(
      `${MFA_PENDING_COOKIE}=; Path=${MFA_COOKIE_PATH}; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
    );
    expect(cleared).not.toMatch(/;\s*Domain=/i);
  });
});
