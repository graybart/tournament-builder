import { notFound } from "next/navigation";
import Link from "next/link";
import { getMatchForScoring, getTournament } from "@/db/queries";
import { formatTime } from "@/lib/time";
import { divisionCode, getDivisionContext } from "@/lib/division";
import { ScoreForm } from "./ScoreForm";

export const dynamic = "force-dynamic";

export default async function ScoreMatchPage({ params }: { params: Promise<{ tid: string; mid: string }> }) {
  const { tid, mid } = await params;
  const [t, row, dctx] = await Promise.all([
    getTournament(Number(tid)),
    getMatchForScoring(Number(tid), Number(mid)),
    getDivisionContext(Number(tid)),
  ]);
  if (!t || !row) notFound();
  const { m, stage, court, pool } = row;
  const div = dctx.multi ? dctx.divisions.find((d) => d.id === stage.divisionId) : undefined;
  return (
    <div className="mx-auto flex max-w-md flex-col gap-3">
      <nav className="text-sm">
        <Link href={`/admin/t/${t.id}/audit?match=${m.id}`} className="font-medium text-darkgold underline">
          Edit history for M{m.number}
        </Link>
      </nav>
      <ScoreForm
        // Keyed by match only: our own save revalidates this page, and remounting would drop the
        // success banner. Taking someone else's version is a full reload anyway.
        key={m.id}
        tid={t.id}
        format={stage.matchFormat}
        match={{
          id: m.id,
          number: m.number,
          version: m.version,
          status: m.status,
          sets: m.sets,
          teamA: row.teamA,
          teamB: row.teamB,
          work: row.work,
          court: court?.name ?? "No court",
          label: (div ? `${divisionCode(div)} · ` : "") + (pool?.name ?? stage.name),
          time: formatTime(m.actualStart ?? m.estStart, t.timezone),
        }}
      />
    </div>
  );
}
