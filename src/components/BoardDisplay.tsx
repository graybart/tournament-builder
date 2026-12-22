"use client";

import type { MatchFormat } from "@/engine/types";
import { setStart } from "@/engine/score";
import { Radio } from "lucide-react";
import { boardSummary } from "@/lib/board";
import { cn } from "@/lib/utils";
import type { LiveBoard } from "./useBoards";

/** Compact live board line: "● Board · Set 2 · 18–15". */
export function BoardChip({ board, className }: { board: LiveBoard; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-md bg-live/10 px-1.5 py-0.5 text-xs font-semibold text-live tabular-nums", className)} title="Live from the court scoreboard">
      <Radio className="size-3.5 animate-pulse" aria-hidden />
      <span className="sr-only">Scoreboard: </span>
      {boardSummary(board.state)}
    </span>
  );
}

/** Big scoreboard (court page): current set large, previous sets small. */
export function BoardPanel({ board, leftLabel, rightLabel, format }: { board: LiveBoard; leftLabel?: string; rightLabel?: string; format?: MatchFormat | null }) {
  const s = board.state;
  const setNo = s.set ?? (s.sets?.length ?? 0) + 1;
  const start = format ? setStart(format, setNo - 1) : 0;
  const ago = Math.max(0, Math.round((Date.now() - new Date(board.receivedAt).getTime()) / 1000));
  const side = (label: string | undefined, score: number, serving: boolean) => (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-1">
      <span className="max-w-full truncate text-sm font-semibold text-header-foreground/80">
        {label}
        {serving && <span className="ml-1 text-[#debd88]">●</span>}
      </span>
      <span className="text-6xl font-black tabular-nums">{score}</span>
    </div>
  );
  return (
    <section aria-label="Live scoreboard" className="flex flex-col gap-2 rounded-xl bg-header p-4 text-header-foreground shadow-sm">
      <div className="flex items-center justify-between text-xs font-semibold tracking-wider uppercase">
        <span className="flex items-center gap-1.5 text-[#ff6fa8]">
          <Radio className="size-3.5 animate-pulse" /> Live scoreboard
        </span>
        <span className="text-header-foreground/70">
          Set {setNo}
          {start ? ` (started ${start}-${start})` : ""} · {ago < 5 ? "just now" : `${ago}s ago`}
        </span>
      </div>
      <div className="flex items-center gap-2">
        {side(s.leftName ?? leftLabel ?? "Left", s.left, s.serving === "left")}
        <span className="text-2xl font-bold text-header-foreground/50">–</span>
        {side(s.rightName ?? rightLabel ?? "Right", s.right, s.serving === "right")}
      </div>
      {s.sets && s.sets.length > 0 && (
        <p className="text-center text-sm text-header-foreground/75 tabular-nums">
          {s.sets.map((x, i) => (
            <span key={i} className="mx-1.5">
              S{i + 1} {x.left}–{x.right}
            </span>
          ))}
        </p>
      )}
      <p className="text-center text-[11px] text-header-foreground/55">Straight from the court’s scoreboard. Official results are entered by the organizers.</p>
    </section>
  );
}
