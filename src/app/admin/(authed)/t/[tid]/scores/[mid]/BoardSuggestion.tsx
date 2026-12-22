"use client";

import { useState } from "react";
import { ArrowDownToLine, ArrowLeftRight, Radio } from "lucide-react";
import { boardSummary, boardForTeams } from "@/lib/board";
import { freshBoard, useBoards } from "@/components/useBoards";
import { Button } from "@/components/ui/button";

/**
 * Suggests this match's scores from its court's scoreboard: the sets the server worked out from
 * the console, as team A/B (HOME is team A unless the director swapped sides). Only shown when the
 * court's scoreboard is attached to this match.
 */
export function BoardSuggestion({
  slug,
  courtId,
  matchId,
  teamA,
  teamB,
  maxSets,
  onUse,
}: {
  slug: string;
  courtId: number | null;
  matchId: number;
  teamA: string;
  teamB: string;
  maxSets: number;
  onUse: (sets: { a: number; b: number }[]) => void;
}) {
  const boards = useBoards(slug, !!courtId);
  const fresh = freshBoard(boards, courtId);
  const any = courtId ? (boards.get(courtId) ?? null) : null;
  const [flips, setFlips] = useState<boolean[]>([]);
  if (!courtId) return null;
  const board = any && any.matchId === matchId ? any : null;
  if (!board)
    return (
      <section aria-label="Scoreboard recorded score" className="flex flex-col gap-1 rounded-xl border border-dashed p-4 text-sm">
        <span className="flex items-center gap-1.5 font-bold">
          <Radio className="size-4" /> Scoreboard recorded score
        </span>
        <span className="text-muted-foreground">The court&rsquo;s scoreboard isn&rsquo;t scoring this match. Change that on the Hub page if it should be.</span>
      </section>
    );
  const st = boardForTeams(board.state, board.sides);
  const all = [...(st.sets ?? []).map((x) => ({ a: x.left, b: x.right })), ...(st.left || st.right ? [{ a: st.left, b: st.right }] : [])];
  const sets = all.map((x, i) => (flips[i] ? { a: x.b, b: x.a } : x)).slice(0, maxSets);
  const ago = Math.max(0, Math.round((Date.now() - new Date(board.receivedAt).getTime()) / 1000));
  return (
    <section aria-label="Court scoreboard suggestion" className="flex flex-col gap-3 rounded-xl border border-live/40 bg-live/5 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-sm font-bold text-live">
          <Radio className={fresh ? "size-4 animate-pulse" : "size-4"} /> Scoreboard recorded score
        </span>
        <span className="text-xs text-muted-foreground">
          {boardSummary(st)} · {ago < 5 ? "just now" : `${ago}s ago`}
        </span>
      </div>
      {sets.length > 0 ? (
        <ul className="flex flex-col gap-1 text-sm">
          {sets.map((x, i) => (
            <li key={i} className="flex items-center gap-3 tabular-nums">
              <span className="w-12 text-muted-foreground">Set {i + 1}</span>
              <span className="font-semibold">
                {x.a} – {x.b}
              </span>
              <Button type="button" variant="ghost" size="sm" className="h-7" onClick={() => setFlips((f) => Object.assign([...f], { [i]: !f[i] }))}>
                <ArrowLeftRight /> Flip
              </Button>
            </li>
          ))}
          <li className="text-xs text-muted-foreground">
            {teamA} first, {teamB} second, using each set&rsquo;s sides from the Hub page. Flip a set here if it&rsquo;s still the wrong way round.
          </li>
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No points yet.</p>
      )}
      <Button type="button" size="sm" className="self-start" disabled={!sets.length} onClick={() => onUse(sets)}>
        <ArrowDownToLine /> Use scoreboard scores
      </Button>
    </section>
  );
}
