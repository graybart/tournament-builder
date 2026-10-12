// Time-zone helpers built on Intl — no date library needed.

/** Offset (ms) of `tz` from UTC at instant `d`. */
function tzOffsetMs(d: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(d.getTime() / 1000) * 1000;
}

/** "2026-10-17T08:00" in `tz` → the UTC instant. Handles DST. */
export function zonedToUtc(local: string, tz: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(local);
  if (!m) throw new Error(`Bad local time: ${local}`);
  const guess = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  let utc = guess - tzOffsetMs(new Date(guess), tz);
  // Re-check once in case the guess and the result straddle a DST change.
  utc = guess - tzOffsetMs(new Date(utc), tz);
  return new Date(utc);
}

/** UTC instant → "2026-10-17T08:00" in `tz`, for <input type="datetime-local">. */
export function utcToZonedInput(d: Date, tz: string): string {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "00";
  return `${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}`;
}

export function formatTime(d: Date | null | undefined, tz: string): string {
  if (!d) return "TBD";
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(d);
}

export function formatDayTime(d: Date | null | undefined, tz: string): string {
  if (!d) return "TBD";
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "numeric", minute: "2-digit" }).format(d);
}

/** Calendar date ("2026-10-17") of an instant in `tz`. */
export function zonedDate(d: Date, tz: string): string {
  return utcToZonedInput(d, tz).slice(0, 10);
}
