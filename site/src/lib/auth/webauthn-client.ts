// Client-side WebAuthn Level 3 helpers with zero external dependencies.
// Uses native browser APIs directly (parseCreationOptionsFromJSON,
// parseRequestOptionsFromJSON, toJSON, getClientCapabilities, Signal API)
// with compact fallbacks for older browsers. Always uses server-provided
// rpId / userId for Signal API calls (never window.location.hostname).

const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

export interface SerializedRegistrationCredential {
  id: string;
  rawId?: string;
  type: "public-key";
  response: {
    clientDataJSON: string;
    attestationObject: string;
    transports?: string[];
  };
}

export interface SerializedAuthenticationCredential {
  id: string;
  rawId?: string;
  type: "public-key";
  response: {
    clientDataJSON: string;
    authenticatorData: string;
    signature: string;
    userHandle: string | null;
  };
}

interface PublicKeyCredentialStaticExt {
  getClientCapabilities?: () => Promise<Record<string, boolean | undefined>>;
  isUserVerifyingPlatformAuthenticatorAvailable?: () => Promise<boolean>;
  parseCreationOptionsFromJSON?: (options: Record<string, unknown>) => PublicKeyCredentialCreationOptions;
  parseRequestOptionsFromJSON?: (options: Record<string, unknown>) => PublicKeyCredentialRequestOptions;
  signalUnknownCredential?: (options: { rpId: string; credentialId: string }) => Promise<void>;
  signalAllAcceptedCredentials?: (options: {
    rpId: string;
    userId: string;
    allAcceptedCredentialIds: string[];
  }) => Promise<void>;
  signalCurrentUserDetails?: (options: {
    rpId: string;
    userId: string;
    name: string;
    displayName: string;
  }) => Promise<void>;
}

function getPkcStatic(): PublicKeyCredentialStaticExt | null {
  if (typeof window === "undefined" || typeof window.PublicKeyCredential !== "function") {
    return null;
  }
  return window.PublicKeyCredential as unknown as PublicKeyCredentialStaticExt;
}

export function isValidBase64Url(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length % 4 !== 1 &&
    BASE64URL_RE.test(value)
  );
}

export function bytesToBase64Url(input: ArrayBuffer | Uint8Array): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + "=".repeat(padLen));
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function isWebAuthnSupported(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  return (
    typeof window.PublicKeyCredential === "function" &&
    Boolean(navigator.credentials && typeof navigator.credentials.create === "function" && typeof navigator.credentials.get === "function")
  );
}

export async function getPasskeyCapabilities(): Promise<{
  supported: boolean;
  platformAuthenticator: boolean;
}> {
  const pkc = getPkcStatic();
  if (!pkc || !isWebAuthnSupported()) {
    return { supported: false, platformAuthenticator: false };
  }
  if (typeof pkc.getClientCapabilities === "function") {
    try {
      const caps = await pkc.getClientCapabilities();
      return {
        supported: true,
        platformAuthenticator: Boolean(caps.passkeyPlatformAuthenticator),
      };
    } catch {
      // Fall through to legacy capability probe.
    }
  }
  if (typeof pkc.isUserVerifyingPlatformAuthenticatorAvailable === "function") {
    try {
      return {
        supported: true,
        platformAuthenticator: await pkc.isUserVerifyingPlatformAuthenticatorAvailable(),
      };
    } catch {
      return { supported: true, platformAuthenticator: false };
    }
  }
  return { supported: true, platformAuthenticator: false };
}

export function parseCreationOptions(
  raw: Record<string, unknown>,
): PublicKeyCredentialCreationOptions {
  const pkc = getPkcStatic();
  if (pkc && typeof pkc.parseCreationOptionsFromJSON === "function") {
    return pkc.parseCreationOptionsFromJSON(raw);
  }
  const user = raw.user as { id: string; name: string; displayName: string };
  const excludeRaw = Array.isArray(raw.excludeCredentials) ? raw.excludeCredentials : undefined;
  return {
    ...(raw as unknown as PublicKeyCredentialCreationOptions),
    challenge: base64UrlToBytes(String(raw.challenge)),
    user: {
      ...user,
      id: base64UrlToBytes(user.id),
    },
    ...(excludeRaw
      ? {
          excludeCredentials: excludeRaw.map((entry) => {
            const item = entry as { type: "public-key"; id: string; transports?: AuthenticatorTransport[] };
            return {
              type: "public-key" as const,
              id: base64UrlToBytes(item.id),
              ...(Array.isArray(item.transports) ? { transports: item.transports } : {}),
            };
          }),
        }
      : {}),
  };
}

export function parseRequestOptions(
  raw: Record<string, unknown>,
): PublicKeyCredentialRequestOptions {
  const pkc = getPkcStatic();
  if (pkc && typeof pkc.parseRequestOptionsFromJSON === "function") {
    return pkc.parseRequestOptionsFromJSON(raw);
  }
  const allowRaw = Array.isArray(raw.allowCredentials) ? raw.allowCredentials : undefined;
  return {
    ...(raw as unknown as PublicKeyCredentialRequestOptions),
    challenge: base64UrlToBytes(String(raw.challenge)),
    ...(allowRaw
      ? {
          allowCredentials: allowRaw.map((entry) => {
            const item = entry as { type: "public-key"; id: string; transports?: AuthenticatorTransport[] };
            return {
              type: "public-key" as const,
              id: base64UrlToBytes(item.id),
              ...(Array.isArray(item.transports) ? { transports: item.transports } : {}),
            };
          }),
        }
      : {}),
  };
}

function readCredToJson(cred: PublicKeyCredential): Record<string, unknown> | null {
  const candidate = cred as PublicKeyCredential & { toJSON?: () => unknown };
  if (typeof candidate.toJSON === "function") {
    const json = candidate.toJSON();
    if (typeof json === "object" && json !== null) {
      return json as unknown as Record<string, unknown>;
    }
  }
  return null;
}

export function serializeRegistrationCredential(
  cred: PublicKeyCredential,
): SerializedRegistrationCredential {
  const att = cred.response as AuthenticatorAttestationResponse;
  const fromJson = readCredToJson(cred);
  if (fromJson && typeof fromJson.response === "object" && fromJson.response !== null) {
    const r = fromJson.response as Record<string, unknown>;
    if (
      typeof fromJson.id === "string" &&
      typeof r.clientDataJSON === "string" &&
      typeof r.attestationObject === "string"
    ) {
      const transports = Array.isArray(r.transports)
        ? r.transports.filter((t): t is string => typeof t === "string").slice(0, 8)
        : typeof att.getTransports === "function"
          ? att.getTransports().slice(0, 8)
          : undefined;
      return {
        id: fromJson.id,
        ...(typeof fromJson.rawId === "string" ? { rawId: fromJson.rawId } : {}),
        type: "public-key",
        response: {
          clientDataJSON: r.clientDataJSON,
          attestationObject: r.attestationObject,
          ...(transports && transports.length > 0 ? { transports } : {}),
        },
      };
    }
  }

  const transports = typeof att.getTransports === "function" ? att.getTransports().slice(0, 8) : [];
  return {
    id: cred.id,
    rawId: bytesToBase64Url(cred.rawId),
    type: "public-key",
    response: {
      clientDataJSON: bytesToBase64Url(att.clientDataJSON),
      attestationObject: bytesToBase64Url(att.attestationObject),
      ...(transports.length > 0 ? { transports } : {}),
    },
  };
}

export function serializeAuthenticationCredential(
  cred: PublicKeyCredential,
): SerializedAuthenticationCredential {
  const assertion = cred.response as AuthenticatorAssertionResponse;
  const fromJson = readCredToJson(cred);
  if (fromJson && typeof fromJson.response === "object" && fromJson.response !== null) {
    const r = fromJson.response as Record<string, unknown>;
    if (
      typeof fromJson.id === "string" &&
      typeof r.clientDataJSON === "string" &&
      typeof r.authenticatorData === "string" &&
      typeof r.signature === "string"
    ) {
      return {
        id: fromJson.id,
        ...(typeof fromJson.rawId === "string" ? { rawId: fromJson.rawId } : {}),
        type: "public-key",
        response: {
          clientDataJSON: r.clientDataJSON,
          authenticatorData: r.authenticatorData,
          signature: r.signature,
          userHandle: typeof r.userHandle === "string" ? r.userHandle : null,
        },
      };
    }
  }

  return {
    id: cred.id,
    rawId: bytesToBase64Url(cred.rawId),
    type: "public-key",
    response: {
      clientDataJSON: bytesToBase64Url(assertion.clientDataJSON),
      authenticatorData: bytesToBase64Url(assertion.authenticatorData),
      signature: bytesToBase64Url(assertion.signature),
      userHandle: assertion.userHandle ? bytesToBase64Url(assertion.userHandle) : null,
    },
  };
}

export async function signalUnknownCredentialSafe(
  rpId: string | null | undefined,
  credentialId: string,
): Promise<void> {
  const pkc = getPkcStatic();
  if (!pkc || typeof pkc.signalUnknownCredential !== "function") return;
  if (!rpId || !isValidBase64Url(credentialId)) return;
  try {
    await pkc.signalUnknownCredential({ rpId, credentialId });
  } catch (err) {
    console.warn("WebAuthn signalUnknownCredential skipped:", err);
  }
}

export async function signalAllAcceptedCredentialsSafe(
  rpId: string | null | undefined,
  userId: string | null | undefined,
  credentialIds: string[],
): Promise<void> {
  const pkc = getPkcStatic();
  if (!pkc || typeof pkc.signalAllAcceptedCredentials !== "function") return;
  if (!rpId || !isValidBase64Url(userId) || !credentialIds.every(isValidBase64Url)) {
    return;
  }
  try {
    await pkc.signalAllAcceptedCredentials({
      rpId,
      userId,
      allAcceptedCredentialIds: credentialIds,
    });
  } catch (err) {
    console.warn("WebAuthn signalAllAcceptedCredentials skipped:", err);
  }
}

export async function signalCurrentUserDetailsSafe(
  rpId: string | null | undefined,
  userId: string | null | undefined,
  name: string,
  displayName: string,
): Promise<void> {
  const pkc = getPkcStatic();
  if (!pkc || typeof pkc.signalCurrentUserDetails !== "function") return;
  if (!rpId || !isValidBase64Url(userId)) return;
  try {
    await pkc.signalCurrentUserDetails({
      rpId,
      userId,
      name,
      displayName,
    });
  } catch (err) {
    console.warn("WebAuthn signalCurrentUserDetails skipped:", err);
  }
}

const ZERO_AAGUID = "00000000-0000-0000-0000-000000000000";

// Curated subset of common passkey providers (UX hinting only; never used for security decisions).
const AAGUID_PROVIDER_NAMES: Readonly<Record<string, string>> = {
  "fbfc3007-154e-4ecc-8c0b-6e020557d7bd": "iCloud Keychain",
  "ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4": "Google Password Manager",
  "08987058-cadc-4b81-b6e1-30de50dcbe96": "Windows Hello",
  "9ddd1817-af5a-4672-a2b9-3e3dd95000a9": "Windows Hello",
  "6028b017-b1d4-4c02-b4b3-afcdafc96bb2": "Windows Hello",
  "bada5566-a7aa-401f-bd96-45619a55120d": "1Password",
  "d548826e-79b4-db40-a3d8-11116f7e8349": "Bitwarden",
  "531126d6-e717-415c-9320-3d9aa6981239": "Dashlane",
  "53414d53-554e-4700-0000-000000000000": "Samsung Pass",
  "2fc0579f-8113-47ea-b116-bb5a8db9202a": "YubiKey 5 Series",
  "cb69481e-8ff7-4039-93ec-0a2729a154a8": "YubiKey 5 Series",
  "ee882879-721c-4913-9775-3dfcce97072a": "YubiKey 5 Series",
  "adce0002-35bc-c60a-648b-0b25f1f05503": "Chrome on Mac",
  "52715808-8754-4c71-b869-019d2b02d38a": "Proton Pass",
};

export function lookupPasskeyProvider(aaguid: string | null | undefined): string | null {
  if (!aaguid) return null;
  const normalized = aaguid.trim().toLowerCase();
  if (normalized === ZERO_AAGUID) return null;
  return AAGUID_PROVIDER_NAMES[normalized] ?? null;
}
