import { notFound } from "next/navigation";
import { getScheduleView } from "@/db/queries";
import { divisionCode, getDivisionContext } from "@/lib/division";
import { Flash, type FlashParams } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { findConflicts, findStageOrderIssues, stageGraph, type Conflict } from "@/engine/queue";
import { db, type Tx } from "@/db/client";
import { latestSnapshot } from "@/db/snapshots";
import { defaultStageStart } from "@/db/schedule";
import { getSiteSettings } from "@/db/site";
import { sideLabels, swissPlaceholders } from "@/db/format";
import { formatTime, utcToZonedInput, zonedDate } from "@/lib/time";
import { ScheduleBoard, type BoardMatch } from "./ScheduleBoard";
import { clearScheduleForm, generateScheduleForm, renumberForm, setStageStartForm } from "./actions";
import { ChevronDown, CircleCheck, CircleX, ListOrdered, TriangleAlert } from "lucide-react";
import { CheckItem, Section } from "@/components/admin/bits";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Field, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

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
  const site = await getSiteSettings(db);
  // Open sides say what they wait on ("Winner of M39"); undrawn Swiss rounds show as placeholders.
  const { labels, placeholders } = await db.transaction(async (tx) => ({
    labels: await sideLabels(tx as unknown as Tx, t.id),
    placeholders: await swissPlaceholders(tx as unknown as Tx, t.id),
  }));
  const dur = (m: { minutes: number | null }) => (m.minutes ?? site.defaultMatchMinutes) * 60_000;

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
      end: m.actualEnd ?? ((m.actualStart ?? m.estStart) ? new Date((m.actualStart ?? m.estStart)!.getTime() + dur(m)) : null),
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
        openA: !m.teamAId,
        openB: !m.teamBId,
        openWork: !m.workTeamId && !!labels.get(m.id)?.work,
        teamA: m.teamAId ? (teamName.get(m.teamAId) ?? "?") : (labels.get(m.id)?.a ?? "Not set"),
        teamB: m.teamBId ? (teamName.get(m.teamBId) ?? "?") : (labels.get(m.id)?.b ?? "Not set"),
        work: m.workTeamId ? (teamName.get(m.workTeamId) ?? null) : (labels.get(m.id)?.work ?? null),
        at: (m.actualStart ?? m.estStart)?.getTime() ?? null,
        time:
          (multiDay && m.estStart ? `${zonedDate(m.estStart, tz).slice(5)} ` : "") + formatTime(m.estStart, tz),
        notBeforeInput: m.notBefore ? utcToZonedInput(m.notBefore, tz) : null,
        minutes: m.minutes ?? null,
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
      <Field className="min-w-56 flex-1">
        <FieldLabel htmlFor="startsAt">{multi && division ? `${division.name} pool play starts` : "Pool play starts"}</FieldLabel>
        <Input id="startsAt" name="startsAt" type="datetime-local" defaultValue={startValue} required />
      </Field>
      <SubmitButton variant="outline">Save start time</SubmitButton>
    </form>
  ) : null;

  return (
    <div className="flex flex-col gap-5">
      <Flash ok={sp.ok} error={sp.error} />

      <Section
        title={
          <>
            {multi && division ? `${division.name} schedule` : "Schedule"}
            {matches.length > 0 && (
              <Badge variant="secondary" className="ml-2 align-middle">
                {matches.length} matches{poolMatches.length > 0 && poolMatches.length !== matches.length ? ` · ${poolMatches.length} pool` : ""}
              </Badge>
            )}
          </>
        }
        description={
          poolMatches.length === 0 ? (
            <>
              Creates every round-robin match for each pool, puts each pool on its own court (extra pools follow on the least-busy courts), orders matches so teams get rest, and assigns work teams. You
              can move anything afterward. {divisionPools.length} pools · about {site.defaultMatchMinutes} min per match. Pool membership locks once the schedule exists.
              {multi && " Courts already used by another division’s pool play get these matches after theirs."}
            </>
          ) : (
            <>Pool matches are generated here; Swiss and bracket matches come from the Tournament Builder. Removing pool matches leaves Swiss and bracket matches alone.</>
          )
        }
      >
        {StartForm}
        {poolMatches.length === 0 ? (
          <form action={generateScheduleForm} className="flex flex-col gap-3">
            <input type="hidden" name="tid" value={t.id} />
            {division && <input type="hidden" name="div" value={division.id} />}
            <FieldSet className="gap-2">
              <FieldLegend className="mb-0 text-sm">Courts to use</FieldLegend>
              <div className="flex flex-wrap gap-2">
                {courts.map((c) => (
                  <CheckItem key={c.id} id={`gen-court-${c.id}`} name="courtIds" value={c.id} label={c.name} defaultChecked={defaultCourts.includes(c.id)} />
                ))}
              </div>
            </FieldSet>
            <SubmitButton size="lg" className="self-start" pendingText="Generating…">
              {multi && division ? `Generate ${divisionCode(division)} pool schedule` : "Generate pool schedule"}
            </SubmitButton>
          </form>
        ) : (
          <div className="flex flex-wrap gap-2">
            <form action={renumberForm}>
              <input type="hidden" name="tid" value={t.id} />
              <SubmitButton variant="outline" size="sm" pendingText="Renumbering…">
                <ListOrdered /> Renumber matches by time
              </SubmitButton>
            </form>
            <form action={clearScheduleForm}>
              <input type="hidden" name="tid" value={t.id} />
              {division && <input type="hidden" name="div" value={division.id} />}
              <SubmitButton
                variant="outline-destructive"
                size="sm"
                pendingText="Clearing…"
                confirm="Delete every pool-play match in this division so you can regenerate it? Swiss and bracket matches stay. Only possible before any scores are entered."
                confirmLabel="Clear schedule"
              >
                {multi && division ? `Remove ${divisionCode(division)} pool matches` : "Remove pool matches"}
              </SubmitButton>
            </form>
          </div>
        )}
      </Section>

      {matches.length > 0 && (
        <>
          <Section id="conflicts-h" title="Conflicts">
            {errors.length === 0 && warnings.length === 0 ? (
              <p className="flex items-center gap-2 font-medium text-success">
                <CircleCheck className="size-4" /> No double-bookings or rest problems.
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {[...errors, ...warnings].map((c, i) => (
                  <li key={i}>
                    <a
                      href={`#m-${c.matchIds[0]}`}
                      className={"flex items-start gap-2 font-medium underline-offset-2 hover:underline " + (c.severity === "error" ? "text-destructive" : "text-gold-ink")}
                    >
                      {c.severity === "error" ? <CircleX className="mt-0.5 size-4 shrink-0" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" />} {c.message}
                    </a>
                  </li>
                ))}
              </ul>
            )}
            {infos.length > 0 && (
              <Collapsible>
                <CollapsibleTrigger className="group flex min-h-9 items-center gap-1 text-left text-sm text-muted-foreground">
                  {infos.length} back-to-back match{infos.length === 1 ? "" : "es"} on the same court (normal in 3- and 4-team pools)
                  <ChevronDown className="size-4 shrink-0 transition-transform group-data-[state=open]:rotate-180" />
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <ul className="mt-1 text-sm text-muted-foreground">
                    {infos.map((c, i) => (
                      <li key={i}>{c.message}</li>
                    ))}
                  </ul>
                </CollapsibleContent>
              </Collapsible>
            )}
          </Section>

          <ScheduleBoard
          defaultMinutes={site.defaultMatchMinutes}
            tid={t.id}
            courts={courts.map((c) => ({ id: c.id, name: c.name }))}
            matches={board}
            placeholders={placeholders.map((p) => ({
              number: p.number,
              courtId: p.courtId,
              label: p.label,
              stage: `${stageName.get(p.stageId) ?? "Swiss"}${p.tag ? ` · ${p.tag}` : ""}`,
              at: p.start?.getTime() ?? null,
              time: (multiDay && p.start ? `${zonedDate(p.start, tz).slice(5)} ` : "") + formatTime(p.start, tz),
            }))}
            teams={teams.map((tm) => ({ id: tm.id, name: tm.name }))}
            pools={divisionPools.map((p) => ({ id: p.id, name: poolName.get(p.id) ?? p.name }))}
            undo={snap ? { label: snap.label, actor: snap.actor, ago: ago(snap.at) } : null}
          />
        </>
      )}
    </div>
  );
}
