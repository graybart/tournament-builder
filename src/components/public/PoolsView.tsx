"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ClipboardList } from "lucide-react";
import type { SnapMatch } from "@/lib/snapshot";
import type { View } from "@/lib/publicView";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useLive } from "./LiveProvider";
import { CollapseAll, CollapseGroup, Empty, MatchCard, MatchMenu, PageTitle, Panel, StatusBadges, TeamLink, hrefs, shortCourt, timeText, winnerSide } from "./bits";
import { StandingsMini } from "./StandingsMini";
import { FutureList } from "./TeamParts";

/** One pool: standings, schedule, results, and where each place goes next. */
export function PoolView({ poolId }: { poolId: number }) {
  const { view } = useLive();
  const p = view.poolById.get(poolId);
  if (!p) return <Empty>Pool not found.</Empty>;
  const stage = view.stageById.get(p.stageId);
  const ms = view.poolMatches(p.id);
  const results = ms.filter((m) => m.status === "final").reverse();
  const div = stage ? view.division(stage.divisionId) : null;

  return (
    <CollapseGroup>
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {div && <BackLink href={`${hrefs.division(view, div.id)}?tab=schedule&round=0`}>{view.multi ? div.name : "Schedule"}</BackLink>}
        <span className="flex-1" />
        {stage && <ScheduleSwitcher view={view} divisionId={stage.divisionId} current={`pool:${p.id}`} />}
      </div>
      <PageTitle sub={`${view.formatText(p.stageId)} · ${view.courtsOf(ms).map((c) => c.name).join(", ") || "Courts TBD"} · ${p.completed}/${p.total} played`}>
        {view.multi && div ? <span className="text-muted-foreground">{view.divisionCode(div.id)} · </span> : null}
        {p.name}
      </PageTitle>
      <CollapseAll className="-mt-2 self-end" />

      <Panel title="Standings" id="standings-h">
        {p.overridden && (
          <Alert variant="warning" className="mb-3">
            <AlertDescription className="text-foreground">Order set by the organizers.</AlertDescription>
          </Alert>
        )}
        <StandingsMini view={view} rows={p.standings} caption={`${p.name} standings`} showSplits={stage?.format.mode === "fixed_sets"} />
      </Panel>

      <Panel title="Schedule" id="schedule-h">
        {!ms.length ? <Empty>Matches haven’t been scheduled yet.</Empty> : <ScheduleTable view={view} matches={ms} />}
      </Panel>

      {results.length > 0 && (
        <Panel title="Results" id="results-h">
          <ol className="flex flex-col gap-2">
            {results.map((m) => (
              <li key={m.id}>
                <MatchCard view={view} m={m} showLabel={false} />
              </li>
            ))}
          </ol>
        </Panel>
      )}

      <Panel title="Future" id="future-h">
        <FutureList view={view} poolId={p.id} />
      </Panel>
    </div>
    </CollapseGroup>
  );
}

/** Compact schedule rows: number, teams (with sets won), work team, time and court. */
export function ScheduleTable({ view, matches }: { view: View; matches: SnapMatch[] }) {
  return (
    <ol className="-mx-4 divide-y">
      {matches.map((m) => {
        const w = winnerSide(m);
        const sets = (s: "a" | "b") => (m.sets.length ? m.sets.filter((x) => (s === "a" ? x.a > x.b : x.b > x.a)).length : null);
        const team = (s: "a" | "b") => {
          const id = s === "a" ? m.a : m.b;
          const { name, placeholder } = view.slotName(m, s);
          return (
            <span className={cn("flex items-center gap-2", w === s && "font-bold")}>
              <span className="min-w-0 flex-1 truncate">
                {id ? (
                  <TeamLink view={view} id={id}>
                    {name}
                  </TeamLink>
                ) : (
                  <span className={cn(placeholder && "text-muted-foreground italic")}>{name}</span>
                )}
              </span>
              {sets(s) !== null && <span className="tabular-nums">{sets(s)}</span>}
            </span>
          );
        };
        return (
          <li key={m.id} className={cn("flex gap-3 px-4 py-2.5", m.status === "live" && "bg-live/5")}>
            <span className="w-9 shrink-0 pt-0.5 text-xs font-bold text-muted-foreground">M{m.number}</span>
            <span className="flex min-w-0 flex-1 flex-col text-sm">
              {team("a")}
              {team("b")}
              {m.work && (
                <span className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                  <ClipboardList className="size-3.5" /> {view.teamName(m.work)}
                </span>
              )}
            </span>
            <span className="flex shrink-0 flex-col items-end gap-0.5 text-right text-xs">
              <span className="font-semibold">{m.status === "live" ? "Now" : timeText(view, m)}</span>
              {m.courtId && <span className="text-muted-foreground">{shortCourt(view.courtName(m.courtId))}</span>}
              <StatusBadges view={view} m={m} />
            </span>
            <MatchMenu view={view} m={m} />
          </li>
        );
      })}
    </ol>
  );
}

export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground">
      <Link prefetch={false} href={href}>
        <ChevronLeft />
        {children}
      </Link>
    </Button>
  );
}

/**
 * Jump to any schedule in the division: every pool and every Swiss or bracket stage, grouped by
 * round (so from Pool X you can go straight to the Swiss or the Silver Play-In).
 */
export function ScheduleSwitcher({ view, divisionId, current }: { view: View; divisionId: number; current: string }) {
  const router = useRouter();
  const rounds = view.roundsOfDivision(divisionId);
  const href = (key: string) => {
    const [kind, id] = key.split(":");
    return kind === "pool" ? hrefs.pool(view, Number(id)) : hrefs.stage(view, Number(id));
  };
  return (
    <NativeSelect aria-label="Go to another schedule" value={current} onChange={(e) => router.push(href(e.target.value))} className="h-9 min-w-44" wrapperClassName="w-auto">
      {rounds.map((r) => (
        <optgroup key={r.index} label={r.label}>
          {r.stages.flatMap((st) =>
            st.type === "pool"
              ? view.poolsOfStage(st.id).map((pl) => (
                  <NativeSelectOption key={`pool:${pl.id}`} value={`pool:${pl.id}`}>
                    {pl.name}
                  </NativeSelectOption>
                ))
              : [
                  <NativeSelectOption key={`stage:${st.id}`} value={`stage:${st.id}`}>
                    {st.name}
                  </NativeSelectOption>,
                ],
          )}
        </optgroup>
      ))}
    </NativeSelect>
  );
}
