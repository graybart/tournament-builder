import type { BracketSlot } from "@/engine/types";

/** Compact form-field encoding for a fixed bracket slot. */
export function encodeSlot(s: BracketSlot): string {
  if (s.kind === "place") return `place:${s.poolId}:${s.place}`;
  if (s.kind === "bestOf") return `bestOf:${s.place}:${s.rank}`;
  return `rank:${s.place}`;
}

export function decodeSlot(v: string): BracketSlot | null {
  const [kind, a, b] = v.split(":");
  const x = Number(a);
  const y = Number(b);
  if (kind === "place" && x > 0 && y > 0) return { kind: "place", poolId: x, place: y };
  if (kind === "bestOf" && x > 0 && y > 0) return { kind: "bestOf", place: x, rank: y };
  if (kind === "rank" && x > 0) return { kind: "rank", place: x };
  return null;
}
