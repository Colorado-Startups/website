// ML-KEM-768 + HKDF-SHA-256 + AES-256-GCM envelope encryption and ML-DSA-65
// verified-member assertion keyring helpers.
//
// Security notes:
//   - Wraps @colorado-startups/post-quantum-encrypted-logins/core (FIPS 203)
//     and /federation (FIPS 204).
//   - Raw private seeds are read strictly from Worker secrets and imported with
//     extractable: false. Never log, return, or store raw seeds.
//   - Binds every envelope to member:<memberId>:<purpose> via AAD so
//     ciphertexts cannot be transplanted across members or purposes.
//   - HMAC-SHA256 v1 verified-member secrets stay separate from PASSWORD_PEPPER.

import {
  decryptEnvelopeToString,
  deriveMlKem768PublicKey,
  encryptEnvelope,
  importMlKem768PrivateKey,
  isPostQuantumWebCryptoSupported,
  parseEnvelopeHeader,
  rotateEnvelope,
  type HmacV1Key,
  type MlKem768DecryptionKey,
  type MlKem768Recipient,
} from "@colorado-startups/post-quantum-encrypted-logins/core";
import {
  createFederationSigningKeyring,
  createMlDsa65KeyEntryFromSeed,
  type FederationKeyEntry,
  type FederationSigningKeyring,
} from "@colorado-startups/post-quantum-encrypted-logins/federation";

export { isPostQuantumWebCryptoSupported, parseEnvelopeHeader };

export const PQ_KEM_KID_V1 = "kem-v1";
export const PQ_KEM_KID_V2 = "kem-v2";

export const PQ_DSA_KID_V1 = "dsa-v1";
export const PQ_DSA_KID_V2 = "dsa-v2";

export const VERIFIED_SESSION_HMAC_KID_V1 = "hmac-v1";
export const VERIFIED_SESSION_HMAC_KID_V2 = "hmac-v2";

const MEMBER_ID_PATTERN = /^[^\s:\u0000-\u001f\u007f]{1,128}$/;
const PURPOSE_PATTERN = /^[a-z0-9_]{1,64}$/;

export type PqKemEnv = Pick<
  Env,
  "PQ_KEM_PRIVATE_SEED_V1" | "PQ_KEM_PRIVATE_SEED_V2" | "PQ_KEM_ACTIVE_KID"
>;

export type PqDsaEnv = Pick<
  Env,
  | "PQ_DSA_PRIVATE_SEED_V1"
  | "PQ_DSA_PRIVATE_SEED_V2"
  | "PQ_DSA_ACTIVE_KID"
  | "VERIFIED_SESSION_HMAC_SECRET_V1"
  | "VERIFIED_SESSION_HMAC_SECRET_V2"
>;

export interface MlKem768Keyring {
  activeRecipient: MlKem768Recipient;
  decryptionKeys: readonly MlKem768DecryptionKey[];
}

/**
 * Builds canonical AAD binding a ciphertext to one member and one secret
 * purpose (`member:<memberId>:<purpose>`). Matches `buildTotpAad` in
 * `@colorado-startups/post-quantum-encrypted-logins/totp` when purpose is
 * `"totp_seed"`.
 */
export function buildMemberSecretAad(memberId: string, purpose: string): string {
  if (!MEMBER_ID_PATTERN.test(memberId)) {
    throw new Error("Invalid memberId for member secret AAD binding");
  }
  if (!PURPOSE_PATTERN.test(purpose)) {
    throw new Error("Invalid purpose for member secret AAD binding");
  }
  return `member:${memberId}:${purpose}`;
}

/**
 * Imports configured ML-KEM-768 private seeds into a non-extractable keyring.
 * Returns null when neither seed is configured. Throws explicitly when
 * `PQ_KEM_ACTIVE_KID` does not match a loaded key (without logging seed data).
 */
export async function loadMlKem768Keyring(env: PqKemEnv): Promise<MlKem768Keyring | null> {
  const decryptionKeys: MlKem768DecryptionKey[] = [];

  if (env.PQ_KEM_PRIVATE_SEED_V1) {
    const privateKey = await importMlKem768PrivateKey(env.PQ_KEM_PRIVATE_SEED_V1, {
      format: "raw-seed",
      extractable: false,
    });
    decryptionKeys.push({ kid: PQ_KEM_KID_V1, privateKey });
  }

  if (env.PQ_KEM_PRIVATE_SEED_V2) {
    const privateKey = await importMlKem768PrivateKey(env.PQ_KEM_PRIVATE_SEED_V2, {
      format: "raw-seed",
      extractable: false,
    });
    decryptionKeys.push({ kid: PQ_KEM_KID_V2, privateKey });
  }

  if (decryptionKeys.length === 0) return null;

  const requestedKid = env.PQ_KEM_ACTIVE_KID?.trim();
  let activeEntry: MlKem768DecryptionKey | undefined;
  if (requestedKid) {
    activeEntry = decryptionKeys.find((entry) => entry.kid === requestedKid);
    if (!activeEntry) {
      throw new Error("PQ_KEM_ACTIVE_KID does not match any configured ML-KEM-768 seed");
    }
  } else {
    activeEntry =
      decryptionKeys.find((entry) => entry.kid === PQ_KEM_KID_V2) ?? decryptionKeys[0];
  }

  if (!activeEntry) return null;
  const publicKey = await deriveMlKem768PublicKey(activeEntry.privateKey);
  return {
    activeRecipient: { kid: activeEntry.kid, publicKey },
    decryptionKeys,
  };
}

function requireKeyring(keyring: MlKem768Keyring | null): MlKem768Keyring {
  if (!keyring) {
    throw new Error("ML-KEM-768 encryption keys are not configured");
  }
  return keyring;
}

export async function encryptMemberSecret(
  env: PqKemEnv,
  memberId: string,
  purpose: string,
  plaintext: string,
): Promise<string> {
  const keyring = requireKeyring(await loadMlKem768Keyring(env));
  const aad = buildMemberSecretAad(memberId, purpose);
  return await encryptEnvelope(plaintext, keyring.activeRecipient, { aad });
}

export async function decryptMemberSecret(
  env: PqKemEnv,
  memberId: string,
  purpose: string,
  envelope: string,
): Promise<string> {
  const keyring = requireKeyring(await loadMlKem768Keyring(env));
  const aad = buildMemberSecretAad(memberId, purpose);
  return await decryptEnvelopeToString(envelope, keyring.decryptionKeys, { aad });
}

export async function rotateMemberSecret(
  env: PqKemEnv,
  memberId: string,
  purpose: string,
  envelope: string,
): Promise<string> {
  const keyring = requireKeyring(await loadMlKem768Keyring(env));
  const aad = buildMemberSecretAad(memberId, purpose);
  return await rotateEnvelope(envelope, keyring.decryptionKeys, keyring.activeRecipient, { aad });
}

/**
 * Loads dedicated HMAC-SHA256 keys for legacy v1 verified-member token
 * dual-issuance and dual-verification during migration. Never reads PASSWORD_PEPPER.
 */
export function loadHmacV1Keys(
  env: Pick<Env, "VERIFIED_SESSION_HMAC_SECRET_V1" | "VERIFIED_SESSION_HMAC_SECRET_V2">,
): HmacV1Key[] {
  const keys: HmacV1Key[] = [];
  const s1 = env.VERIFIED_SESSION_HMAC_SECRET_V1?.trim();
  if (s1) {
    keys.push({ kid: VERIFIED_SESSION_HMAC_KID_V1, secret: s1 });
  }
  const s2 = env.VERIFIED_SESSION_HMAC_SECRET_V2?.trim();
  if (s2) {
    keys.push({ kid: VERIFIED_SESSION_HMAC_KID_V2, secret: s2 });
  }
  return keys;
}

/**
 * Imports configured ML-DSA-65 private seeds into a non-extractable federation
 * keyring, attaching any dedicated HMAC v1 keys for dual-verification. Returns
 * null when neither ML-DSA seed is configured. Throws explicitly when
 * `PQ_DSA_ACTIVE_KID` does not match a loaded key (without logging seed data).
 */
export async function loadMlDsa65Keyring(
  env: PqDsaEnv,
): Promise<FederationSigningKeyring | null> {
  const entries: FederationKeyEntry[] = [];

  const seedV1 = env.PQ_DSA_PRIVATE_SEED_V1?.trim();
  if (seedV1) {
    entries.push(await createMlDsa65KeyEntryFromSeed(PQ_DSA_KID_V1, seedV1));
  }

  const seedV2 = env.PQ_DSA_PRIVATE_SEED_V2?.trim();
  if (seedV2) {
    entries.push(await createMlDsa65KeyEntryFromSeed(PQ_DSA_KID_V2, seedV2));
  }

  if (entries.length === 0) return null;

  const requestedKid = env.PQ_DSA_ACTIVE_KID?.trim();
  let active: FederationKeyEntry | undefined;
  if (requestedKid) {
    active = entries.find((entry) => entry.kid === requestedKid);
    if (!active) {
      throw new Error("PQ_DSA_ACTIVE_KID does not match any configured ML-DSA-65 seed");
    }
  } else {
    active = entries.find((entry) => entry.kid === PQ_DSA_KID_V2) ?? entries[0];
  }

  if (!active) return null;

  const previousKeys = entries
    .filter((entry) => entry.kid !== active.kid)
    .map((entry) => ({ kid: entry.kid, publicKey: entry.publicKey }));
  const hmacV1Keys = loadHmacV1Keys(env);

  return createFederationSigningKeyring({
    active,
    ...(previousKeys.length > 0 ? { previousKeys } : {}),
    ...(hmacV1Keys.length > 0 ? { hmacV1Keys } : {}),
  });
}
