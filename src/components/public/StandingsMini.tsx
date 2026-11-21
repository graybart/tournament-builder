"use client";

import Link from "next/link";
import type { StandingRow } from "@/engine/standings";
import type { View } from "@/lib/publicView";
import { hrefs } from "./bits";

const pct = (f: number, a: number) => (f + a ? `${((f / (f + a)) * 100).toFixed(1)}%` : "—");

/** Pool or Swiss standings like Otto: Match W-L, Set W-L, Point %. */
export function StandingsMini({
  view,
  rows,
  caption,
  highlightTeamId,
  showSplits,
}: {
  view: View;
  rows: StandingRow[];
  caption: string;
  highlightTeamId?: number;
  showSplits?: boolean;
}) {
  const notes = rows.filter((r) => r.tieNotes.length);
  return (
    <div className="flex flex-col gap-2">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-navy/15 text-left text-xs uppercase tracking-wide text-navy/60">
            <th scope="col" className="w-7 py-1.5 pr-1 font-semibold">
              #
            </th>
            <th scope="col" className="py-1.5 font-semibold">
              Team
            </th>
            <th scope="col" className="w-14 px-1 py-1.5 text-center font-semibold">
              Match
            </th>
            <th scope="col" className="w-12 px-1 py-1.5 text-center font-semibold">
              Set
            </th>
            <th scope="col" className="w-14 py-1.5 pl-1 text-right font-semibold">
              Pt %
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.teamId}
              className={
                "border-b border-navy/8 last:border-0 " +
                (r.teamId === highlightTeamId ? "bg-lightgold/40 font-semibold " : "") +
                (r.unresolved ? "bg-buzz/15" : "")
              }
            >
              <td className="py-2 pr-1 font-bold tabular-nums">
                {r.played ? r.rank : "–"}
                {r.unresolved ? "*" : ""}
              </td>
              <th scope="row" className="py-2 pr-1 text-left leading-tight font-semibold break-words">
                <Link prefetch={false} href={hrefs.team(view, r.teamId)} className="underline-offset-2 hover:underline">
                  {view.teamName(r.teamId)}
                </Link>
              </th>
              <td className="px-1 py-2 text-center tabular-nums">
                {r.wins}-{r.losses}
                {showSplits && r.splits ? `-${r.splits}` : ""}
              </td>
              <td className="px-1 py-2 text-center tabular-nums">
                {r.setsWon}-{r.setsLost}
              </td>
              <td className="py-2 pl-1 text-right tabular-nums">{pct(r.pointsFor, r.pointsAgainst)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.some((r) => r.unresolved) && <p className="text-xs text-navy/70">* Still tied — organizers will decide the order.</p>}
      {notes.length > 0 && (
        <details className="text-sm">
          <summary className="flex min-h-10 cursor-pointer items-center font-medium text-darkgold">How ties were broken</summary>
          <ul className="flex flex-col gap-1 pl-4">
            {notes.map((r) => (
              <li key={r.teamId} className="list-disc">
                <strong>{view.teamName(r.teamId)}:</strong> {r.tieNotes.join(" ")}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
