"use client";

import { useState } from "react";
import { ArrowDownToLine, Radio } from "lucide-react";
import { boardSummary, boardToSets } from "@/lib/board";
import { freshBoard, useBoards } from "@/components/useBoards";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

/**
 * Suggests scores from the court's live scoreboard. The board only knows left/right, so the
 * organizer says which side team A started on and whether teams switched sides each set.
 */
export function BoardSuggestion({
  slug,
  courtId,
  teamA,
  teamB,
  maxSets,
  onUse,
}: {
  slug: string;
  courtId: number | null;
  teamA: string;
  teamB: string;
  maxSets: number;
  onUse: (sets: { a: number; b: number }[]) => void;
}) {
  const boards = useBoards(slug, !!courtId);
  const board = freshBoard(boards, courtId);
  const [aStartsLeft, setAStartsLeft] = useState(true);
  const [switchSides, setSwitchSides] = useState(true);
  if (!board) return null;
  const sets = boardToSets(board.state, { aStartsLeft, switchSides }).slice(0, maxSets);
  const ago = Math.max(0, Math.round((Date.now() - new Date(board.receivedAt).getTime()) / 1000));
  return (
    <section aria-label="Court scoreboard suggestion" className="flex flex-col gap-3 rounded-xl border border-live/40 bg-live/5 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-sm font-bold text-live">
          <Radio className="size-4 animate-pulse" /> Court scoreboard
        </span>
        <span className="text-xs text-muted-foreground">
          {boardSummary(board.state)} · {ago < 5 ? "just now" : `${ago}s ago`}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="flex items-center gap-2">
          <span className="text-muted-foreground">Set 1, {teamA} was on the</span>
          <ToggleGroup type="single" variant="outline" size="sm" value={aStartsLeft ? "left" : "right"} onValueChange={(v) => v && setAStartsLeft(v === "left")}>
            <ToggleGroupItem value="left" className="px-3">
              Left
            </ToggleGroupItem>
            <ToggleGroupItem value="right" className="px-3">
              Right
            </ToggleGroupItem>
          </ToggleGroup>
        </span>
        <span className="flex items-center gap-2">
          <Switch id="switch-sides" checked={switchSides} onCheckedChange={setSwitchSides} />
          <Label htmlFor="switch-sides" className="font-normal">
            Teams switch sides each set
          </Label>
        </span>
      </div>
      {sets.length > 0 ? (
        <ol className="flex flex-wrap gap-2 text-sm tabular-nums">
          {sets.map((s, i) => (
            <li key={i} className="rounded-md border bg-card px-2.5 py-1">
              <span className="text-muted-foreground">S{i + 1}</span> {s.a}–{s.b}
            </li>
          ))}
          <li className="self-center text-xs text-muted-foreground">
            ({teamA} first, {teamB} second)
          </li>
        </ol>
      ) : (
        <p className="text-sm text-muted-foreground">Board is at 0–0.</p>
      )}
      <Button type="button" variant="outline" size="sm" className="self-start" disabled={!sets.length} onClick={() => onUse(sets)}>
        <ArrowDownToLine /> Use board scores
      </Button>
      <p className="text-xs text-muted-foreground">Check before saving — the board isn’t tied to this match and may show a different one.</p>
    </section>
  );
}
