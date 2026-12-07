// The short-lived download link: /api/download?t=<token>. Website#181.
//
// A token names the Checkout session, the price, the OS and an expiry, and
// carries an HMAC-SHA256 over them under DOWNLOAD_LINK_SECRET. Nothing is
// stored. A link past its expiry, with a good signature, sends the buyer back
// to the download page, which checks the purchase again and signs fresh links.

import { OSES, type Os } from "./catalog";
import { sessionMode } from "./stripe";

/** A goal: long enough to click and start the download, short enough that a shared link dies quickly. */
export const LINK_TTL_S = 600;

export interface LinkClaims {
  session: string;
  price: string;
  os: Os;
  /** Expiry, in Unix seconds. */
  exp: number;
}

const PRICE = /^price_[A-Za-z0-9]{1,100}$/;
const encoder = new TextEncoder();

function b64url(bytes: ArrayBuffer): string {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64url(s: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(s)) return null;
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=");
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function hmacKey(secret: string, use: "sign" | "verify"): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [use]);
}

const body = (c: LinkClaims) => `${c.session}.${c.price}.${c.os}.${c.exp}`;

/** The token for one download. Session and price IDs hold no dots, so the fields split cleanly. */
export async function signLink(claims: LinkClaims, secret: string): Promise<string> {
  const data = body(claims);
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret, "sign"), encoder.encode(data));
  return `${data}.${b64url(sig)}`;
}

/**
 * The claims of a token this Worker signed, with `expired` set once its time
 * is up. Null for anything else: a bad shape, an unknown OS or a signature
 * that does not match.
 */
export async function readLink(
  token: string,
  secret: string,
  nowS: number = Math.floor(Date.now() / 1000),
): Promise<(LinkClaims & { expired: boolean }) | null> {
  const parts = token.split(".");
  if (parts.length !== 5) return null;
  const [session, price, os, exp, sig] = parts as [string, string, string, string, string];
  if (!sessionMode(session) || !PRICE.test(price) || !(OSES as readonly string[]).includes(os) || !/^\d{1,12}$/.test(exp)) {
    return null;
  }
  const sigBytes = unb64url(sig);
  if (!sigBytes) return null;
  const claims: LinkClaims = { session, price, os: os as Os, exp: Number(exp) };
  const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret, "verify"), sigBytes, encoder.encode(body(claims)));
  if (!ok) return null;
  return { ...claims, expired: claims.exp <= nowS };
}
