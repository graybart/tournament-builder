"use client";

import type { StandingRow } from "@/engine/standings";
import type { View } from "@/lib/publicView";
import { cn } from "@/lib/utils";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ChevronDown } from "lucide-react";
import { TeamLink } from "./bits";

const pct = (f: number, a: number) => (f + a ? `${((f / (f + a)) * 100).toFixed(1)}%` : "—");

/** Pool or Swiss standings like Otto: Match W-L, Set W-L, Point %. */
export function StandingsMini({
  view,
  rows,
  caption,
  highlightTeamId,
  showSplits,
  bleed = 4,
}: {
  view: View;
  rows: StandingRow[];
  caption: string;
  highlightTeamId?: number;
  showSplits?: boolean;
  /** Horizontal padding of the card around the table; row highlights stretch to its edges. */
  bleed?: 4 | 6;
}) {
  // Static class names so Tailwind sees them.
  const out = bleed === 4 ? "-mx-4" : "-mx-6";
  const first = bleed === 4 ? "pl-4" : "pl-6";
  const last = bleed === 4 ? "pr-4" : "pr-6";
  // Before a team has played, everyone is level — that isn't a tie to flag yet.
  const tied = (r: StandingRow) => r.unresolved && r.played > 0;
  const notes = rows.filter((r) => r.tieNotes.length);
  return (
    <div className="flex flex-col gap-2">
      <div className={out}>
      <Table className="table-fixed">
        <TableCaption className="sr-only">{caption}</TableCaption>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className={cn("w-12", first)}>#</TableHead>
            <TableHead>Team</TableHead>
            <TableHead className="w-17 text-center">Match</TableHead>
            <TableHead className="w-12 text-center">Set</TableHead>
            <TableHead className={cn("w-21 text-right", last)}>Pt %</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.teamId} className={cn(r.teamId === highlightTeamId && "bg-gold-soft/60 font-semibold", tied(r) && "bg-warning/10")}>
              <TableCell className={cn("font-bold tabular-nums", first)}>
                {r.played ? r.rank : "–"}
                {tied(r) ? "*" : ""}
              </TableCell>
              <TableCell className="leading-tight font-semibold break-words whitespace-normal">
                <TeamLink view={view} id={r.teamId}>
                  {view.teamName(r.teamId)}
                </TeamLink>
              </TableCell>
              <TableCell className="text-center tabular-nums">
                {r.wins}-{r.losses}
                {showSplits && r.splits ? `-${r.splits}` : ""}
              </TableCell>
              <TableCell className="text-center tabular-nums">
                {r.setsWon}-{r.setsLost}
              </TableCell>
              <TableCell className={cn("text-right tabular-nums", last)}>{pct(r.pointsFor, r.pointsAgainst)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      </div>
      {rows.some(tied) && <p className="text-xs text-muted-foreground">* Still tied — organizers will decide the order.</p>}
      {notes.length > 0 && (
        <Collapsible>
          <CollapsibleTrigger className="group flex min-h-9 items-center gap-1 text-sm font-semibold text-link">
            How ties were broken <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="flex flex-col gap-1 pl-4 text-sm">
              {notes.map((r) => (
                <li key={r.teamId} className="list-disc">
                  <strong>{view.teamName(r.teamId)}:</strong> {r.tieNotes.join(" ")}
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
