import { notFound } from "next/navigation";
import Link from "next/link";
import { getMatchForScoring, getTournament } from "@/db/queries";
import { formatTime } from "@/lib/time";
import { divisionCode, getDivisionContext } from "@/lib/division";
import { ScoreForm } from "./ScoreForm";
import { ChevronLeft, History } from "lucide-react";
import { Button } from "@/components/ui/button";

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
      <nav className="flex items-center justify-between">
        <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground">
          <Link href={`/admin/t/${t.id}/scores`}>
            <ChevronLeft /> All matches
          </Link>
        </Button>
        <Button asChild variant="link" size="sm">
          <Link href={`/admin/t/${t.id}/audit?match=${m.id}`}>
            <History /> Edit history
          </Link>
        </Button>
      </nav>
      <ScoreForm
        // Keyed by match only: our own save revalidates this page, and remounting would drop the
        // success banner. Taking someone else's version is a full reload anyway.
        key={m.id}
        tid={t.id}
        slug={t.slug}
        courtId={m.courtId}
        liveScoreboards={!!t.settings.liveScoreboards}
        format={m.matchFormat ?? stage.matchFormat}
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
