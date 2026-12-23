import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

// Small secrets admins need to read back (the scoring and QR passwords), encrypted with a key
// derived from SESSION_SECRET (AES-256-GCM). Stored as "v1.<iv>.<tag>.<data>" (base64url).

function key() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) throw new Error("SESSION_SECRET must be set (16+ characters).");
  return createHash("sha256").update(`secretbox:${s}`).digest();
}

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

/** The secret, or null when it can't be read (missing, or SESSION_SECRET changed). */
export function open(sealed: string | null | undefined): string | null {
  const [v, iv, tag, data] = (sealed ?? "").split(".");
  if (v !== "v1" || !iv || !tag || !data) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** Does `input` match the sealed secret? Constant time. */
export function matchesSealed(input: string, sealed: string | null | undefined): boolean {
  const s = open(sealed);
  if (s === null) return false;
  const a = createHash("sha256").update(input.normalize("NFKC")).digest();
  const b = createHash("sha256").update(s.normalize("NFKC")).digest();
  return timingSafeEqual(a, b);
}
