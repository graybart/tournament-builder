// Account sessions and score-reporter sessions in HMAC-signed cookies. Uses Web Crypto only,
// so it runs in the proxy, server components, and server actions with no dependencies.

export const SESSION_COOKIE = "tb_admin";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 3; // 3 days covers a tournament weekend
/** A score reporter signed in with an event's reporting password. */
export const REPORT_COOKIE = "tb_report";

/** A signed-in account (admin or scorer). Permissions are checked against the database on use. */
export interface Session {
  typ: "account";
  /** Account id. */
  uid: number;
  /** Display name, recorded in the score edit log. */
  name: string;
  /** The account's session version when signed in; bumping it signs the account out everywhere. */
  v: number;
  exp: number;
}

/** Someone who entered an event's reporting password and their name. */
export interface ReporterSession {
  typ: "reporter";
  tid: number;
  name: string;
  /** The event's reporting-password version; changing the password signs them out. */
  v: number;
  exp: number;
}

const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function key(): Promise<CryptoKey> {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("SESSION_SECRET must be set (16+ characters).");
  }
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

async function sign(obj: object): Promise<string> {
  const payload = b64url(enc.encode(JSON.stringify(obj)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await key(), enc.encode(payload)));
  return `${payload}.${b64url(sig)}`;
}

async function verify(token: string | undefined): Promise<Record<string, unknown> | null> {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  try {
    // crypto.subtle.verify compares in constant time.
    const ok = await crypto.subtle.verify("HMAC", await key(), fromB64url(sig), enc.encode(payload));
    if (!ok) return null;
    const v = JSON.parse(new TextDecoder().decode(fromB64url(payload))) as Record<string, unknown>;
    if (typeof v.exp !== "number" || v.exp < Date.now() / 1000) return null;
    return v;
  } catch {
    return null;
  }
}

export async function signSession(account: { id: number; name: string; sessionVersion: number }): Promise<string> {
  const s: Session = { typ: "account", uid: account.id, name: account.name, v: account.sessionVersion, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS };
  return sign(s);
}

/** Checks the signature and expiry only; lib/session checks the account still exists and may do this. */
export async function verifySession(token: string | undefined): Promise<Session | null> {
  const v = await verify(token);
  if (!v || v.typ !== "account" || typeof v.uid !== "number" || typeof v.name !== "string" || typeof v.v !== "number") return null;
  return v as unknown as Session;
}

export async function signReporter(tid: number, name: string, version: number): Promise<string> {
  const s: ReporterSession = { typ: "reporter", tid, name, v: version, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS };
  return sign(s);
}

export async function verifyReporter(token: string | undefined): Promise<ReporterSession | null> {
  const v = await verify(token);
  if (!v || v.typ !== "reporter" || typeof v.tid !== "number" || typeof v.name !== "string" || typeof v.v !== "number") return null;
  return v as unknown as ReporterSession;
}

/**
 * The old shared organizer password (ADMIN_PASSWORD). Only used once now: to prove you may create
 * the first owner account on a site that has no accounts yet.
 */
export async function setupPasswordMatches(input: string): Promise<boolean> {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) return false;
  const k = await key();
  const [a, b] = await Promise.all([crypto.subtle.sign("HMAC", k, enc.encode(input)), crypto.subtle.sign("HMAC", k, enc.encode(expected))]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!;
  return diff === 0;
}
