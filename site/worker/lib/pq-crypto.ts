// ML-KEM-768 + HKDF-SHA-256 + AES-256-GCM envelope encryption helper for
// member secrets stored in D1 (such as TOTP seeds in WEB-1B).
//
// Security notes:
//   - Wraps @colorado-startups/post-quantum-encrypted-logins/core (FIPS 203).
//   - Raw private seeds are read strictly from Worker secrets and imported with
//     extractable: false. Never log, return, or store raw seeds.
//   - Binds every envelope to member:<memberId>:<purpose> via AAD so
//     ciphertexts cannot be transplanted across members or purposes.

import {
  decryptEnvelopeToString,
  deriveMlKem768PublicKey,
  encryptEnvelope,
  importMlKem768PrivateKey,
  isPostQuantumWebCryptoSupported,
  parseEnvelopeHeader,
  rotateEnvelope,
  type MlKem768DecryptionKey,
  type MlKem768Recipient,
} from "@colorado-startups/post-quantum-encrypted-logins/core";

export { isPostQuantumWebCryptoSupported, parseEnvelopeHeader };

export const PQ_KEM_KID_V1 = "kem-v1";
export const PQ_KEM_KID_V2 = "kem-v2";

const MEMBER_ID_PATTERN = /^[^\s:\u0000-\u001f\u007f]{1,128}$/;
const PURPOSE_PATTERN = /^[a-z0-9_]{1,64}$/;

export type PqKemEnv = Pick<
  Env,
  "PQ_KEM_PRIVATE_SEED_V1" | "PQ_KEM_PRIVATE_SEED_V2" | "PQ_KEM_ACTIVE_KID"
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
