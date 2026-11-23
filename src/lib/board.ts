// Scoreboard feed from each court's device (e.g. an ESP32 driving the scoreboard).
// The board knows sides (left/right), not teams: teams switch sides between sets, so mapping the
// board onto a match is done when an organizer accepts the scores. Pure helpers, no DB.

export interface BoardSet {
  left: number;
  right: number;
}

export interface BoardState {
  /** Current set's points shown on the board. */
  left: number;
  right: number;
  /** Current set number (1-based), if the board tracks it. */
  set?: number;
  /** Finished sets, oldest first, if the board tracks them. */
  sets?: BoardSet[];
  /** Optional labels the board shows (team names typed on the controller). */
  leftName?: string;
  rightName?: string;
  serving?: "left" | "right" | null;
}

/** How long a board counts as "live" after its last update. */
export const BOARD_FRESH_MS = 2 * 60_000;

const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 99 ? v : null);
const str = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 40) || undefined : undefined);

/**
 * Validate a payload from a device. Accepts a few spellings so firmware can stay simple:
 * {left, right} or {home, away} or {a, b}; optional set, sets[], names, serving.
 */
export function parseBoardPayload(body: unknown): { ok: true; state: BoardState } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Send a JSON object." };
  const b = body as Record<string, unknown>;
  const left = int(b.left ?? b.home ?? b.a);
  const right = int(b.right ?? b.away ?? b.b);
  if (left === null || right === null) return { ok: false, error: "`left` and `right` must be whole numbers from 0 to 99." };
  const state: BoardState = { left, right };
  const set = int(b.set);
  if (set !== null && set >= 1 && set <= 9) state.set = set;
  if (Array.isArray(b.sets)) {
    const sets: BoardSet[] = [];
    for (const x of b.sets.slice(0, 9)) {
      const o = (x ?? {}) as Record<string, unknown>;
      const l = int(o.left ?? o.home ?? o.a);
      const r = int(o.right ?? o.away ?? o.b);
      if (l === null || r === null) return { ok: false, error: "Each entry in `sets` needs `left` and `right`." };
      sets.push({ left: l, right: r });
    }
    state.sets = sets;
  }
  const ln = str(b.leftName);
  const rn = str(b.rightName);
  if (ln) state.leftName = ln;
  if (rn) state.rightName = rn;
  if (b.serving === "left" || b.serving === "right") state.serving = b.serving;
  return { ok: true, state };
}

/**
 * Turn a board into set scores for a match's team A / team B.
 * `aStartsLeft`: team A was on the board's left in set 1. `switchSides`: teams change sides
 * every set (usual in volleyball). The current set is included when anyone has scored.
 */
export function boardToSets(state: BoardState, opts: { aStartsLeft: boolean; switchSides: boolean }): { a: number; b: number }[] {
  const all: BoardSet[] = [...(state.sets ?? [])];
  if (state.left > 0 || state.right > 0) all.push({ left: state.left, right: state.right });
  return all.map((s, i) => {
    const aLeft = opts.switchSides && i % 2 === 1 ? !opts.aStartsLeft : opts.aStartsLeft;
    return aLeft ? { a: s.left, b: s.right } : { a: s.right, b: s.left };
  });
}

/** "Set 2 · 18–15" for display. */
export function boardSummary(state: BoardState): string {
  const setNo = state.set ?? (state.sets?.length ?? 0) + 1;
  return `Set ${setNo} · ${state.left}–${state.right}`;
}

/** A new random device key (URL-safe, 24 chars). */
export function newBoardKey(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_");
}
