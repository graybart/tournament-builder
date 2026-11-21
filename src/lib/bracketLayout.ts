// Bracket tree layout (pure, so it can be tested). Positions in px for BracketsView.
import { isThirdPlace } from "./publicView";
import type { SnapMatch } from "./snapshot";

export const BOX_W = 236;
export const HEAD = 24;
export const ROW = 30;
export const FOOT = 22;
export const BOX_H = HEAD + ROW * 2 + FOOT + 7; // + borders and divider
const GAP_Y = 18;
export const GAP_X = 44;
const TOP = 34; // room for round headers

export interface Placed {
  m: SnapMatch;
  x: number;
  y: number;
}

/** Lay out a single-elimination bracket left to right, each match centered on its feeders. */
export function layoutBracket(matches: SnapMatch[]) {
  const total = Math.max(0, ...matches.map((m) => m.round));
  const third = matches.find((m) => isThirdPlace(m, total)) ?? null;
  const main = matches.filter((m) => m !== third);
  const byId = new Map(main.map((m) => [m.id, m]));
  const final = main.find((m) => m.round === total) ?? null;
  const placed = new Map<number, Placed>();
  const edges: { from: number; to: number; side: "a" | "b" }[] = [];
  let slot = 0;
  const minRound = Math.min(...main.map((m) => m.round));
  const x = (round: number) => (round - minRound) * (BOX_W + GAP_X);

  // Returns the center y of the subtree rooted at `m`.
  const place = (m: SnapMatch): number => {
    const centers: number[] = [];
    for (const side of ["a", "b"] as const) {
      const src = side === "a" ? m.aSrc : m.bSrc;
      const child = src?.kind === "winner" ? byId.get(src.matchId) : undefined;
      if (child) {
        centers.push(place(child));
        edges.push({ from: child.id, to: m.id, side });
      } else if (m.round > minRound) {
        centers.push(slot++ * (BOX_H + GAP_Y) + BOX_H / 2); // a bye: keep the spacing a match would take
      }
    }
    const center = centers.length ? centers.reduce((a, b) => a + b, 0) / centers.length : slot++ * (BOX_H + GAP_Y) + BOX_H / 2;
    placed.set(m.id, { m, x: x(m.round), y: TOP + center - BOX_H / 2 });
    return center;
  };
  if (final) place(final);
  // Anything not reachable from the final (unusual) goes underneath.
  for (const m of main.sort((a, b) => a.round - b.round || (a.pos ?? 0) - (b.pos ?? 0))) {
    if (!placed.has(m.id)) placed.set(m.id, { m, x: x(m.round), y: TOP + slot++ * (BOX_H + GAP_Y) });
  }
  let height = Math.max(TOP + BOX_H, ...[...placed.values()].map((p) => p.y + BOX_H));
  if (third) {
    const f = final ? placed.get(final.id) : undefined;
    const y = Math.max(height + 36, (f?.y ?? 0) + BOX_H + 70);
    placed.set(third.id, { m: third, x: x(third.round), y });
    height = y + BOX_H;
  }
  const rounds = [...new Set(main.map((m) => m.round))].sort((a, b) => a - b);
  const width = (rounds.length ? x(rounds.at(-1)!) : 0) + BOX_W;
  return { placed: [...placed.values()], edges, width, height: height + 8, rounds, total, third, x };
}

