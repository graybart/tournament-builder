import { notFound } from "next/navigation";
import { getScheduleView } from "@/db/queries";
import { divisionCode, getDivisionContext } from "@/lib/division";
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
  const dctx = await getDivisionContext(Number(tid));
  const view = await getScheduleView(Number(tid));
  if (!view) notFound();
  const { tournament: t, courts, teams, stages, pools, matches } = view;
  const tz = t.timezone;
  const division = dctx.current;
  const multi = dctx.multi && dctx.divisions.length > 0;
  const poolStage = stages.find((s) => s.type === "pool" && s.divisionId === division?.id) ?? null;
  const poolMatches = poolStage ? matches.filter((m) => m.stageId === poolStage.id) : [];
  const divisionPools = pools.filter((p) => p.stageId === poolStage?.id);
  const teamName = new Map(teams.map((tm) => [tm.id, tm.name]));
  const codeOfStage = new Map(
    stages.map((s) => {
      const d = dctx.divisions.find((x) => x.id === s.divisionId);
      return [s.id, d ? divisionCode(d) : ""];
    }),
  );
  const prefix = (stageId: number) => (multi ? `${codeOfStage.get(stageId)} · ` : "");
  const poolName = new Map(pools.map((p) => [p.id, `${prefix(p.stageId)}${p.name}`]));
  const stageName = new Map(stages.map((s) => [s.id, `${prefix(s.id)}${s.name}`]));
  const defaultCourts = division?.courtIds?.length ? division.courtIds : courts.map((c) => c.id);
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
      // Played matches use their real times; the rest use estimates.
      start: m.actualStart ?? m.estStart,
      end: m.actualEnd ?? ((m.actualStart ?? m.estStart) ? new Date((m.actualStart ?? m.estStart)!.getTime() + dur) : null),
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
      {division && <input type="hidden" name="div" value={division.id} />}
      <div className="field min-w-56 flex-1">
        <label htmlFor="startsAt">{multi && division ? `${division.name} pool play starts` : "Pool play starts"}</label>
        <input id="startsAt" name="startsAt" type="datetime-local" defaultValue={startValue} required />
      </div>
      <SubmitButton className="btn-secondary">Save start time</SubmitButton>
    </form>
  ) : null;

  return (
    <div className="flex flex-col gap-6">
      <Flash ok={sp.ok} error={sp.error} />

      <section className="card flex flex-col gap-4">
        <h2 className="text-lg font-semibold">
          {multi && division ? `${division.name} pool schedule` : "Pool schedule"}
          {poolMatches.length > 0 && <span className="ml-2 text-sm font-normal text-navy/70">{poolMatches.length} matches</span>}
        </h2>
        {poolMatches.length === 0 && (
          <>
            <p>
              Creates every round-robin match for each pool, puts each pool on its own court (extra pools follow on the
              least-busy courts), orders matches so teams get rest, and assigns work teams. You can move anything afterward.
            </p>
            <p className="hint">
              {divisionPools.length} pools · about {t.settings.defaultMatchMinutes} min per match. Pool membership locks once the
              schedule exists.
              {multi && " Courts already used by another division’s pool play get these matches after theirs."}
            </p>
          </>
        )}
        {StartForm}
        {poolMatches.length === 0 ? (
          <form action={generateScheduleForm} className="flex flex-col gap-3">
            <input type="hidden" name="tid" value={t.id} />
            {division && <input type="hidden" name="div" value={division.id} />}
            <fieldset>
              <legend className="font-medium">Courts to use</legend>
              <div className="mt-1 flex flex-wrap gap-x-4">
                {courts.map((c) => (
                  <label key={c.id} className="flex min-h-10 items-center gap-2 text-sm">
                    <input type="checkbox" name="courtIds" value={c.id} defaultChecked={defaultCourts.includes(c.id)} className="size-5" />
                    {c.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <SubmitButton pendingText="Generating…">
              {multi && division ? `Generate ${divisionCode(division)} pool schedule` : "Generate pool schedule"}
            </SubmitButton>
          </form>
        ) : (
          <div className="flex flex-wrap gap-2">
            <form action={renumberForm}>
              <input type="hidden" name="tid" value={t.id} />
              <SubmitButton className="btn-secondary btn-sm" pendingText="Renumbering…">
                Renumber matches by time
              </SubmitButton>
            </form>
            <form action={clearScheduleForm}>
              <input type="hidden" name="tid" value={t.id} />
              {division && <input type="hidden" name="div" value={division.id} />}
              <SubmitButton
                className="btn-danger btn-sm"
                pendingText="Clearing…"
                confirm="Delete every pool match in this division? Only possible before any scores are entered."
              >
                {multi && division ? `Clear ${divisionCode(division)} pool schedule` : "Clear pool schedule"}
              </SubmitButton>
            </form>
          </div>
        )}
      </section>

      {matches.length > 0 && (
        <>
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
            pools={divisionPools.map((p) => ({ id: p.id, name: poolName.get(p.id) ?? p.name }))}
            undo={snap ? { label: snap.label, actor: snap.actor, ago: ago(snap.at) } : null}
          />
        </>
      )}
    </div>
  );
}
