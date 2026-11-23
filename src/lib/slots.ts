import type { BracketSlot } from "@/engine/types";

/** Compact form-field encoding for a bracket line's source. */
export function encodeSlot(s: BracketSlot): string {
  switch (s.kind) {
    case "place":
      return `place:${s.poolId}:${s.place}`;
    case "bestOf":
      return `bestOf:${s.place}:${s.rank}${s.stageId ? `:${s.stageId}` : ""}`;
    case "rank":
      return `rank:${s.place}${s.stageId ? `:${s.stageId}` : ""}`;
    case "seed":
      return `seed:${s.seed}`;
    case "result":
      return `result:${s.matchId}:${s.result}`;
    case "team":
      return `team:${s.teamId}`;
  }
}

export function decodeSlot(v: string): BracketSlot | null {
  const [kind, a, b, c] = v.split(":");
  const x = Number(a);
  const y = Number(b);
  const z = Number(c);
  if (kind === "place" && x > 0 && y > 0) return { kind: "place", poolId: x, place: y };
  if (kind === "bestOf" && x > 0 && y > 0) return z > 0 ? { kind: "bestOf", place: x, rank: y, stageId: z } : { kind: "bestOf", place: x, rank: y };
  if (kind === "rank" && x > 0) return y > 0 ? { kind: "rank", place: x, stageId: y } : { kind: "rank", place: x };
  if (kind === "seed" && x > 0) return { kind: "seed", seed: x };
  if (kind === "result" && x > 0 && (b === "winner" || b === "loser")) return { kind: "result", matchId: x, result: b };
  if (kind === "team" && x > 0) return { kind: "team", teamId: x };
  return null;
}
