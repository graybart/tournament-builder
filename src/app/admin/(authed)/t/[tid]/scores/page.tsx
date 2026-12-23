import { notFound } from "next/navigation";
import { reportingOf } from "@/lib/reporting";
import { getScheduleView } from "@/db/queries";
import { db, type Tx } from "@/db/client";
import { sideLabels } from "@/db/format";
import { divisionCode, getDivisionContext } from "@/lib/division";
import { formatSets } from "@/engine/score";
import { formatTime } from "@/lib/time";
import { ScoresList, type ListMatch } from "./ScoresList";
import { Card } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Radio } from "lucide-react";
import { listAlerts } from "@/db/hub";
import { SubNav } from "@/components/admin/SubNav";
import { pendingReports } from "@/db/reports";
import { PendingReports } from "@/components/admin/PendingReports";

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

  const nav = (
    <SubNav
      items={[
        { href: `/admin/t/${t.id}/scores`, label: "Matches" },
        { href: `/admin/t/${t.id}/audit`, label: "Log" },
        ...(reportingOf(t.settings.reporting).mode === "links" ? [{ href: `/admin/t/${t.id}/scores/links`, label: "Match links" }] : []),
      ]}
    />
  );
  const pending = (await db.transaction((tx) => pendingReports(tx as unknown as Tx, t.id))).map((r) => ({ ...r, at: r.at.toISOString() }));
  if (list.length === 0) {
    return (
      <>
        {nav}
        <Card className="items-center p-8 text-center text-muted-foreground">No matches yet. Generate the pool schedule on the Schedule tab first.</Card>
      </>
    );
  }
  // Matches the court scoreboards say are over but nobody has confirmed yet.
  const waiting = t.settings.liveScoreboards
    ? (await db.transaction((tx) => listAlerts(tx as unknown as Tx, t.id))).filter((a) => a.kind === "confirm" || a.kind === "unconfirmed")
    : [];
  return (
    <div className="mx-auto max-w-xl">
      {nav}
      <PendingReports tid={t.id} reports={pending} />
      {waiting.length > 0 && (
        <Alert className="mb-4 border-live/40 bg-live/5">
          <Radio className="text-live" />
          <AlertTitle>
            {waiting.length} match{waiting.length === 1 ? " is" : "es are"} over on the scoreboard, waiting for you to confirm
          </AlertTitle>
          <AlertDescription className="flex flex-col gap-1">
            {waiting.map((a, i) => (
              <span key={i}>{a.message}</span>
            ))}
            <a href={`/admin/t/${t.id}/advanced/hub`} className="font-semibold text-link underline-offset-2 hover:underline">
              Confirm on the Hub page
            </a>
          </AlertDescription>
        </Alert>
      )}
      <ScoresList tid={t.id} courts={courts.map((c) => ({ id: c.id, name: c.name }))} matches={list} />
    </div>
  );
}
