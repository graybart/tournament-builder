import { notFound } from "next/navigation";
import { getScheduleView } from "@/db/queries";
import { db, type Tx } from "@/db/client";
import { sideLabels } from "@/db/format";
import { divisionCode, getDivisionContext } from "@/lib/division";
import { formatSets } from "@/engine/score";
import { formatTime } from "@/lib/time";
import { ScoresList, type ListMatch } from "./ScoresList";
import { Card } from "@/components/ui/card";
import { SubNav } from "@/components/admin/SubNav";

export const dynamic = "force-dynamic";

export default async function ScoresPage({ params }: { params: Promise<{ tid: string }> }) {
  const tid = Number((await params).tid);
  const [view, dctx] = await Promise.all([getScheduleView(tid), getDivisionContext(tid)]);
  if (!view) notFound();
  const { tournament: t, courts, teams, pools, stages, matches } = view;
  const name = new Map(teams.map((x) => [x.id, x.name]));
  const open = await db.transaction((tx) => sideLabels(tx as unknown as Tx, t.id));
  const courtName = new Map(courts.map((c) => [c.id, c.name]));
  const courtOrder = new Map(courts.map((c, i) => [c.id, i]));
  const stageOf = new Map(stages.map((s) => [s.id, s]));
  const prefix = (stageId: number) => {
    if (!dctx.multi) return "";
    const d = dctx.divisions.find((x) => x.id === stageOf.get(stageId)?.divisionId);
    return d ? `${divisionCode(d)} · ` : "";
  };
  const label = (m: (typeof matches)[number]) =>
    prefix(m.stageId) + (m.poolId ? (pools.find((p) => p.id === m.poolId)?.name ?? "") : (stageOf.get(m.stageId)?.name ?? ""));

  const list: ListMatch[] = matches
    .slice()
    .sort(
      (a, b) =>
        (a.estStart?.getTime() ?? Infinity) - (b.estStart?.getTime() ?? Infinity) ||
        (courtOrder.get(a.courtId ?? -1) ?? 99) - (courtOrder.get(b.courtId ?? -1) ?? 99),
    )
    .map((m) => ({
      id: m.id,
      number: m.number,
      courtId: m.courtId,
      court: m.courtId ? (courtName.get(m.courtId) ?? "") : "No court",
      label: label(m),
      time: formatTime(m.actualStart ?? m.estStart, t.timezone),
      teamA: m.teamAId ? (name.get(m.teamAId) ?? "?") : (open.get(m.id)?.a ?? "Not set"),
      teamB: m.teamBId ? (name.get(m.teamBId) ?? "?") : (open.get(m.id)?.b ?? "Not set"),
      status: m.status,
      score: formatSets(m.sets),
      needsReview: m.needsReview,
    }));

  const nav = <SubNav items={[{ href: `/admin/t/${t.id}/scores`, label: "Matches" }, { href: `/admin/t/${t.id}/audit`, label: "Log" }]} />;
  if (list.length === 0) {
    return (
      <>
        {nav}
        <Card className="items-center p-8 text-center text-muted-foreground">No matches yet. Generate the pool schedule on the Schedule tab first.</Card>
      </>
    );
  }
  return (
    <div className="mx-auto max-w-xl">
      {nav}
      <ScoresList tid={t.id} courts={courts.map((c) => ({ id: c.id, name: c.name }))} matches={list} />
    </div>
  );
}
