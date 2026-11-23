"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight, ClipboardList } from "lucide-react";
import type { SnapMatch } from "@/lib/snapshot";
import type { View } from "@/lib/publicView";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useLive } from "./LiveProvider";
import { Empty, MatchCard, MatchMenu, PageTitle, Panel, StatusBadges, TeamLink, hrefs, shortCourt, timeText, winnerSide } from "./bits";
import { StandingsMini } from "./StandingsMini";
import { FutureList } from "./TeamParts";

/** One pool: standings, schedule, results, and where each place goes next. */
export function PoolView({ poolId }: { poolId: number }) {
  const { view } = useLive();
  const p = view.poolById.get(poolId);
  if (!p) return <Empty>Pool not found.</Empty>;
  const stage = view.stageById.get(p.stageId);
  const siblings = view.poolsOfStage(p.stageId);
  const i = siblings.findIndex((x) => x.id === p.id);
  const prev = siblings[i - 1];
  const next = siblings[i + 1];
  const ms = view.poolMatches(p.id);
  const results = ms.filter((m) => m.status === "final").reverse();
  const div = stage ? view.division(stage.divisionId) : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        {div && <BackLink href={`${hrefs.division(view, div.id)}?tab=schedule&round=0`}>{view.multi ? div.name : "Schedule"}</BackLink>}
        <span className="flex-1" />
        <PrevNext view={view} prev={prev ? { id: prev.id, name: prev.name } : null} next={next ? { id: next.id, name: next.name } : null} kind="pool" />
      </div>
      <PageTitle sub={`${view.formatText(p.stageId)} · ${view.courtsOf(ms).map((c) => c.name).join(", ") || "Courts TBD"} · ${p.completed}/${p.total} played`}>
        {view.multi && div ? <span className="text-muted-foreground">{view.divisionCode(div.id)} · </span> : null}
        {p.name}
      </PageTitle>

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

export function PrevNext({
  view,
  prev,
  next,
  kind,
}: {
  view: View;
  prev: { id: number; name: string } | null;
  next: { id: number; name: string } | null;
  kind: "pool" | "stage";
}) {
  const href = (id: number) => (kind === "pool" ? hrefs.pool(view, id) : hrefs.stage(view, id));
  return (
    <span className="flex gap-1.5">
      {prev && (
        <Button asChild variant="outline" size="sm" className="rounded-full">
          <Link prefetch={false} href={href(prev.id)} aria-label={`Previous: ${prev.name}`}>
            <ChevronLeft />
            {prev.name}
          </Link>
        </Button>
      )}
      {next && (
        <Button asChild variant="outline" size="sm" className="rounded-full">
          <Link prefetch={false} href={href(next.id)} aria-label={`Next: ${next.name}`}>
            {next.name}
            <ChevronRight />
          </Link>
        </Button>
      )}
    </span>
  );
}
