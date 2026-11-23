// Match-format helpers shared by admin forms (client-safe).
import type { MatchFormat } from "@/engine/types";

/** "Best of 3 (25/25/15), start 4-4, cap 29" */
export function describeFormat(f: MatchFormat): string {
  const t = f.targets.slice(0, f.sets).join("/");
  const base =
    f.mode === "best_of"
      ? f.sets === 1
        ? `1 set to ${f.targets[0] ?? 25}`
        : `Best of ${f.sets} (${t})`
      : `${f.sets} set${f.sets === 1 ? "" : "s"} to ${t}`;
  const extras = [f.startAt ? `start ${f.startAt}-${f.startAt}` : null, f.cap ? `cap ${f.cap}` : null].filter(Boolean);
  return extras.length ? `${base}, ${extras.join(", ")}` : base;
}

/** Read a format from form fields `${prefix}mode`, `sets`, `targets`, `winBy`, `start`, `cap`. */
export function formatFromForm(fd: FormData, prefix: string, fallback: MatchFormat): MatchFormat {
  const get = (k: string) => fd.get(`${prefix}${k}`);
  if (get("mode") === null) return fallback;
  const mode = get("mode") === "fixed_sets" ? "fixed_sets" : "best_of";
  const sets = Math.min(7, Math.max(1, Number(get("sets")) || fallback.sets));
  const targets = String(get("targets") ?? "")
    .split(/[\/, ]+/)
    .map(Number)
    .filter((n) => n > 0 && n < 100);
  const start = Math.max(0, Math.min(20, Number(get("start")) || 0));
  const cap = Number(get("cap")) || 0;
  return {
    mode,
    sets,
    targets: targets.length ? targets : fallback.targets,
    winBy: Math.max(1, Math.min(5, Number(get("winBy")) || 2)),
    ...(start ? { startAt: start } : {}),
    cap: cap > 0 ? cap : null,
  };
}
