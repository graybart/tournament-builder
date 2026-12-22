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
  const extras = [startText(f), f.cap ? `cap ${f.cap}` : null].filter(Boolean);
  return extras.length ? `${base}, ${extras.join(", ")}` : base;
}

/** "start 4-4", "start 4-4 (set 3 at 0-0)", or null when sets start at 0-0. */
export function startText(f: MatchFormat): string | null {
  if (!f.startAt) return null;
  const decider = f.mode === "best_of" && f.sets >= 3 && !f.startDecider ? ` (set ${f.sets} at 0-0)` : "";
  return `start ${f.startAt}-${f.startAt}${decider}`;
}

/**
 * A stage's scoring with any rounds that differ: "Best of 3 (25/25/15) · QF: 1 set to 25".
 * `rounds` lists each round's name and own format (null = the stage's).
 */
export function describeStageFormat(base: MatchFormat, rounds: { name: string; format: MatchFormat | null | undefined }[], short = describeFormat): string {
  const main = short(base);
  const diff = rounds.filter((r) => r.format && short(r.format) !== main);
  // Group consecutive rounds with the same scoring ("R1–R2: …").
  const parts: string[] = [];
  for (const r of diff) parts.push(`${r.name}: ${short(r.format!)}`);
  return parts.length ? `${main} · ${parts.join(" · ")}` : main;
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
  const startDecider = get("startDecider") === "on";
  const cap = Number(get("cap")) || 0;
  return {
    mode,
    sets,
    targets: targets.length ? targets : fallback.targets,
    winBy: Math.max(1, Math.min(5, Number(get("winBy")) || 2)),
    ...(start ? { startAt: start } : {}),
    ...(start && startDecider ? { startDecider: true } : {}),
    cap: cap > 0 ? cap : null,
  };
}
