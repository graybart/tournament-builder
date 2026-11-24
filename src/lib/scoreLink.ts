// Live score pages from other scoring apps, linked per court.

/** The iPhone "Scoreboard" app's Live Display page. */
export const SCOREBOARD_APP_LIVE = "https://scoreboard-bba48.web.app/live/";

/** Its display codes: 8 characters, no 0/1/I/O. */
const CODE = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/;

/**
 * A court's live score link from what the organizer typed: a Scoreboard-app display code
 * ("JG34KGN3"), its Live Display link, or any other http(s) live-score page. null = not valid.
 */
export function normalizeScoreLink(input: string): string | null {
  const v = input.trim();
  if (!v) return null;
  if (CODE.test(v.toUpperCase())) return SCOREBOARD_APP_LIVE + v.toUpperCase();
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** "Scoreboard app · JG34KGN3", or the host for other sources. */
export function describeScoreLink(url: string): string {
  if (url.startsWith(SCOREBOARD_APP_LIVE)) return `Scoreboard app · ${url.slice(SCOREBOARD_APP_LIVE.length).replace(/\/$/, "")}`;
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
