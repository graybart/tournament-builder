import { notFound } from "next/navigation";
import { getScheduleView } from "@/db/queries";
import { Flash, type FlashParams } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { findConflicts, findStageOrderIssues, stageGraph, type Conflict } from "@/engine/queue";
import { db, type Tx } from "@/db/client";
import { latestSnapshot } from "@/db/snapshots";
import { defaultStageStart } from "@/db/schedule";
import { formatTime, utcToZonedInput, zonedDate } from "@/lib/time";
import { ScheduleBoard, type BoardMatch } from "./ScheduleBoard";
import { clearScheduleForm, generateScheduleForm, renumberForm, setStageStartForm } from "./actions";

export const dynamic = "force-dynamic";

export default async function SchedulePage({
  params,
  searchParams,
}: {
  params: Promise<{ tid: string }>;
  searchParams: FlashParams;
}) {
  const [{ tid }, sp] = await Promise.all([params, searchParams]);
  const view = await getScheduleView(Number(tid));
  if (!view) notFound();
  const { tournament: t, courts, teams, stages, pools, matches } = view;
  const tz = t.timezone;
  const poolStage = stages.find((s) => s.type === "pool") ?? null;
  const poolMatches = poolStage ? matches.filter((m) => m.stageId === poolStage.id) : [];
  const teamName = new Map(teams.map((tm) => [tm.id, tm.name]));
  const poolName = new Map(pools.map((p) => [p.id, p.name]));
  const stageName = new Map(stages.map((s) => [s.id, s.name]));
  const dur = t.settings.defaultMatchMinutes * 60_000;

  const conflicts = findConflicts(
    matches.map((m) => ({
      id: m.id,
      number: m.number,
      courtId: m.courtId,
      queueOrder: m.queueOrder,
      teamAId: m.teamAId,
      teamBId: m.teamBId,
      workTeamId: m.workTeamId,
      start: m.estStart,
      end: m.estStart ? new Date(m.estStart.getTime() + dur) : null,
    })),
    (id) => teamName.get(id) ?? "Unknown team",
  );
  const stageById = new Map(stages.map((s) => [s.id, s]));
  const { level: levels } = stageGraph(
    stages.map((s) => ({ id: s.id, sourceStageId: s.type === "pool" ? null : ((s.config as { sourceStageId?: number }).sourceStageId ?? null) })),
  );
  conflicts.push(
    ...findStageOrderIssues(
      matches.map((m) => ({
        id: m.id,
        number: m.number,
        courtId: m.courtId,
        queueOrder: m.queueOrder,
        level: levels.get(m.stageId) ?? 0,
        stageName: stageById.get(m.stageId)?.name ?? "",
      })),
      (id) => courts.find((c) => c.id === id)?.name ?? "court",
    ),
  );
  const severityRank = { error: 0, warning: 1, info: 2 } as const;
  conflicts.sort((x, y) => severityRank[x.severity] - severityRank[y.severity]);
  const snap = await latestSnapshot(db as unknown as Tx, t.id);
  const ago = (d: Date) => {
    const mins = Math.max(0, Math.round((Date.now() - d.getTime()) / 60_000));
    return mins < 1 ? "just now" : mins < 60 ? `${mins} min ago` : `${Math.round(mins / 60)} h ago`;
  };
  const byMatch = new Map<number, Conflict[]>();
  for (const c of conflicts) {
    if (c.severity === "info") continue;
    for (const id of c.matchIds) byMatch.set(id, [...(byMatch.get(id) ?? []), c]);
  }
  const errors = conflicts.filter((c) => c.severity === "error");
  const warnings = conflicts.filter((c) => c.severity === "warning");
  const infos = conflicts.filter((c) => c.severity === "info");

  const multiDay = t.endDate !== t.startDate;
  const board: BoardMatch[] = matches
    .slice()
    .sort((a, b) => (a.queueOrder ?? 1e9) - (b.queueOrder ?? 1e9) || a.number - b.number)
    .map((m) => {
      const cs = byMatch.get(m.id) ?? [];
      return {
        id: m.id,
        number: m.number,
        courtId: m.courtId,
        label: m.poolId ? (poolName.get(m.poolId) ?? "") : (stageName.get(m.stageId) ?? ""),
        stageType: stageById.get(m.stageId)?.type ?? "pool",
        movedByHand: !!m.overrides.court,
        poolId: m.poolId,
        teamAId: m.teamAId,
        teamBId: m.teamBId,
        workTeamId: m.workTeamId,
        teamA: m.teamAId ? (teamName.get(m.teamAId) ?? "?") : "TBD",
        teamB: m.teamBId ? (teamName.get(m.teamBId) ?? "?") : "TBD",
        work: m.workTeamId ? (teamName.get(m.workTeamId) ?? null) : null,
        time:
          (multiDay && m.estStart ? `${zonedDate(m.estStart, tz).slice(5)} ` : "") + formatTime(m.estStart, tz),
        notBeforeInput: m.notBefore ? utcToZonedInput(m.notBefore, tz) : null,
        status: m.status,
        pinned: !!m.notBefore,
        severity: cs.some((c) => c.severity === "error") ? "error" : cs.length ? "warning" : null,
        problems: [...new Set(cs.map((c) => c.message))],
      };
    });

  const startValue = utcToZonedInput(poolStage?.startsAt ?? defaultStageStart(t), tz);

  const StartForm = poolStage ? (
    <form action={setStageStartForm} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="tid" value={t.id} />
      <input type="hidden" name="stageId" value={poolStage.id} />
      <div className="field min-w-56 flex-1">
        <label htmlFor="startsAt">Pool play starts</label>
        <input id="startsAt" name="startsAt" type="datetime-local" defaultValue={startValue} required />
      </div>
      <SubmitButton className="btn-secondary">Save start time</SubmitButton>
    </form>
  ) : null;

  return (
    <div className="flex flex-col gap-6">
      <Flash ok={sp.ok} error={sp.error} />

      {poolMatches.length === 0 ? (
        <section className="card flex flex-col gap-4">
          <h2 className="text-lg font-semibold">Generate the pool schedule</h2>
          <p>
            Creates every round-robin match for each pool, puts each pool on its own court (extra pools follow on the
            least-busy courts), orders matches so teams get rest, and assigns work teams. You can move anything afterward.
          </p>
          <p className="hint">
            {pools.length} pools · {courts.length} courts · about {t.settings.defaultMatchMinutes} min per match. Pool membership
            locks once the schedule exists.
          </p>
          {StartForm}
          <form action={generateScheduleForm}>
            <input type="hidden" name="tid" value={t.id} />
            <SubmitButton pendingText="Generating…">Generate pool schedule</SubmitButton>
          </form>
        </section>
      ) : (
        <>
          <section className="card flex flex-col gap-4">
            {StartForm}
            <div className="flex flex-wrap gap-2">
              <form action={renumberForm}>
                <input type="hidden" name="tid" value={t.id} />
                <SubmitButton className="btn-secondary btn-sm" pendingText="Renumbering…">
                  Renumber matches by time
                </SubmitButton>
              </form>
              <form action={clearScheduleForm}>
                <input type="hidden" name="tid" value={t.id} />
                <SubmitButton
                  className="btn-danger btn-sm"
                  pendingText="Clearing…"
                  confirm="Delete every pool match? Only possible before any scores are entered."
                >
                  Clear pool schedule
                </SubmitButton>
              </form>
            </div>
          </section>

          <section aria-labelledby="conflicts-h" className="card flex flex-col gap-2">
            <h2 id="conflicts-h" className="text-lg font-semibold">
              Conflicts
            </h2>
            {errors.length === 0 && warnings.length === 0 ? (
              <p className="font-medium text-lawn">✓ No double-bookings or rest problems.</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {[...errors, ...warnings].map((c, i) => (
                  <li key={i}>
                    <a
                      href={`#m-${c.matchIds[0]}`}
                      className={"font-medium underline-offset-2 hover:underline " + (c.severity === "error" ? "text-azalea" : "text-darkgold")}
                    >
                      {c.severity === "error" ? "✖" : "⚠"} {c.message}
                    </a>
                  </li>
                ))}
              </ul>
            )}
            {infos.length > 0 && (
              <details>
                <summary className="flex min-h-10 cursor-pointer items-center text-sm text-navy/70">
                  {infos.length} back-to-back match{infos.length === 1 ? "" : "es"} on the same court (normal in 3- and 4-team
                  pools)
                </summary>
                <ul className="mt-1 text-sm text-navy/70">
                  {infos.map((c, i) => (
                    <li key={i}>{c.message}</li>
                  ))}
                </ul>
              </details>
            )}
          </section>

          <ScheduleBoard
            tid={t.id}
            courts={courts.map((c) => ({ id: c.id, name: c.name }))}
            matches={board}
            teams={teams.map((tm) => ({ id: tm.id, name: tm.name }))}
            pools={pools.filter((p) => p.stageId === poolStage?.id).map((p) => ({ id: p.id, name: p.name }))}
            undo={snap ? { label: snap.label, actor: snap.actor, ago: ago(snap.at) } : null}
          />
        </>
      )}
    </div>
  );
}
