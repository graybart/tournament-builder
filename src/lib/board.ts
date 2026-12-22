// Court scoreboards as viewers see them. The hub's console reports HOME/GUEST ("left"/"right"
// here); the server works out sets and which match it is (db/hub.ts). Pure helpers, no DB.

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

/** A court that hasn't been heard from for this long shows as not live (heartbeats come every ~2 s). */
export const BOARD_FRESH_MS = 15_000;

/** A board's sets and current points as the match's team A/B, using each set's sides (see engine/setInference homeIsA). */
export function boardForTeams(state: BoardState, sides: readonly boolean[]): BoardState {
  const aHome = (i: number) => {
    for (let k = Math.min(i, sides.length - 1); k >= 0; k--) if (typeof sides[k] === "boolean") return sides[k]!;
    return true;
  };
  const cur = Math.max(0, (state.set ?? (state.sets?.length ?? 0) + 1) - 1);
  const flipCur = !aHome(cur);
  return {
    ...state,
    left: flipCur ? state.right : state.left,
    right: flipCur ? state.left : state.right,
    sets: state.sets?.map((x, i) => (aHome(i) ? x : { left: x.right, right: x.left })),
    leftName: flipCur ? state.rightName : state.leftName,
    rightName: flipCur ? state.leftName : state.rightName,
  };
}

/** "Set 2 · 18–15" for display. */
export function boardSummary(state: BoardState): string {
  const setNo = state.set ?? (state.sets?.length ?? 0) + 1;
  return `Set ${setNo} · ${state.left}–${state.right}`;
}

