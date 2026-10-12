export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "tournament"
  );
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
  const sep = path.includes("?") ? "&" : "?";
  return `${path}${sep}${kind}=${encodeURIComponent(msg)}`;
}
