import type { StandingRow } from "@/engine/standings";
import { cn } from "@/lib/utils";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/** Pool standings table for organizers (more columns than the public one). */
export function StandingsTable({
  rows,
  nameOf,
  caption,
  showSplits,
  highlightTeamId,
}: {
  rows: StandingRow[];
  nameOf: (id: number) => string;
  caption: string;
  showSplits: boolean;
  highlightTeamId?: number;
}) {
  const ratio = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : "—");
  const notes = rows.filter((r) => r.tieNotes.length);
  return (
    <div className="flex flex-col gap-2">
      <Table>
        <TableCaption className="sr-only">{caption}</TableCaption>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-8 pl-0">#</TableHead>
            <TableHead>Team</TableHead>
            <TableHead className="text-center" title={showSplits ? "Wins-Losses-Splits" : "Wins-Losses"}>
              {showSplits ? "W-L-S" : "W-L"}
            </TableHead>
            <TableHead className="text-center">Sets</TableHead>
            <TableHead className="text-right">Pts ±</TableHead>
            <TableHead className="hidden pr-0 text-right sm:table-cell">Pt ratio</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.teamId} className={cn(r.teamId === highlightTeamId && "bg-gold-soft/60 font-semibold", r.unresolved && r.played > 0 && "bg-warning/10")}>
              <TableCell className="pl-0 font-bold tabular-nums">
                {r.rank}
                {r.unresolved && r.played > 0 ? "*" : ""}
              </TableCell>
              <TableCell className="font-semibold whitespace-normal">{nameOf(r.teamId)}</TableCell>
              <TableCell className="text-center tabular-nums">
                {r.wins}-{r.losses}
                {showSplits ? `-${r.splits}` : ""}
              </TableCell>
              <TableCell className="text-center tabular-nums">
                {r.setsWon}-{r.setsLost}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {r.pointDiff > 0 ? "+" : ""}
                {r.pointDiff}
              </TableCell>
              <TableCell className="hidden pr-0 text-right tabular-nums sm:table-cell">{ratio(r.pointRatio)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {notes.length > 0 && (
        <details className="text-sm">
          <summary className="flex min-h-9 cursor-pointer items-center font-semibold text-link">How ties were broken</summary>
          <ul className="mt-1 flex flex-col gap-1">
            {notes.map((r) => (
              <li key={r.teamId}>
                <strong>{nameOf(r.teamId)}:</strong> {r.tieNotes.join(" ")}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
