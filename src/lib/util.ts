/** Top-level paths the site uses itself; a tournament link name can't be one of these. */
const RESERVED = new Set(["admin", "api", "report", "r"]);

export function slugify(s: string): string {
  const slug =
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "tournament";
  return RESERVED.has(slug) ? `${slug}-event` : slug;
}

export function intOr(v: FormDataEntryValue | null | undefined, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) && v !== null && v !== "" ? Math.trunc(n) : fallback;
}

export function str(v: FormDataEntryValue | null | undefined): string {
  return typeof v === "string" ? v.trim() : "";
}

export function clamp(n: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, n));
}

/** Build a redirect URL carrying a one-time status message shown by <Flash>. */
export function withFlash(path: string, msg: string, kind: "ok" | "error" = "ok"): string {
  // The message goes in the query, before any #section.
  const [base, hash] = path.split("#", 2) as [string, string | undefined];
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}${kind}=${encodeURIComponent(msg)}${hash ? `#${hash}` : ""}`;
}

/** A form value exactly as typed (passwords: spaces count). */
export function rawStr(v: FormDataEntryValue | null | undefined): string {
  return typeof v === "string" ? v : "";
}
