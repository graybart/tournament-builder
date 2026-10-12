import type { StandingRow } from "@/engine/standings";

/** Pool standings table. Used by admin and public pages. */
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
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b-2 border-navy/20 text-left">
            <th scope="col" className="w-8 py-2 pr-1">
              #
            </th>
            <th scope="col" className="py-2">
              Team
            </th>
            <th scope="col" className="px-1 py-2 text-center" title={showSplits ? "Wins-Losses-Splits" : "Wins-Losses"}>
              {showSplits ? "W-L-S" : "W-L"}
            </th>
            <th scope="col" className="px-1 py-2 text-center">
              Sets
            </th>
            <th scope="col" className="px-1 py-2 text-right">
              Pts ±
            </th>
            <th scope="col" className="hidden px-1 py-2 text-right sm:table-cell">
              Pt ratio
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.teamId}
              className={
                "border-b border-navy/10 " +
                (r.teamId === highlightTeamId ? "bg-lightgold/40 font-semibold " : "") +
                (r.unresolved ? "bg-buzz/15" : "")
              }
            >
              <td className="py-2 pr-1 font-bold tabular-nums">
                {r.rank}
                {r.unresolved ? "*" : ""}
              </td>
              <th scope="row" className="py-2 text-left font-semibold">
                {nameOf(r.teamId)}
              </th>
              <td className="px-1 py-2 text-center tabular-nums">
                {r.wins}-{r.losses}
                {showSplits ? `-${r.splits}` : ""}
              </td>
              <td className="px-1 py-2 text-center tabular-nums">
                {r.setsWon}-{r.setsLost}
              </td>
              <td className="px-1 py-2 text-right tabular-nums">
                {r.pointDiff > 0 ? "+" : ""}
                {r.pointDiff}
              </td>
              <td className="hidden px-1 py-2 text-right tabular-nums sm:table-cell">{ratio(r.pointRatio)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {notes.length > 0 && (
        <details className="text-sm">
          <summary className="flex min-h-10 cursor-pointer items-center font-medium text-darkgold">How ties were broken</summary>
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
