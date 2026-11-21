"use client";

import Link from "next/link";
import type { SnapMatch } from "@/lib/snapshot";
import type { View } from "@/lib/publicView";
import { useLive } from "./LiveProvider";
import { Empty, MatchCard, MatchMenu, Panel, StatusPills, hrefs, shortCourt, timeText, winnerSide } from "./bits";
import { ChevronLeft, ChevronRight, WhistleIcon } from "./icons";
import { StandingsMini } from "./StandingsMini";
import { FutureList } from "./TeamParts";

/** One pool: standings, results, schedule, and where each place goes next. */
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
        {div && (
          <Link prefetch={false} href={`${hrefs.division(view, div.id)}?tab=schedule&round=0`} className="text-sm font-semibold text-darkgold underline">
            {view.multi ? div.name : "Schedule"}
          </Link>
        )}
        <span className="flex-1" />
        <PrevNext view={view} prev={prev ? { id: prev.id, name: prev.name } : null} next={next ? { id: next.id, name: next.name } : null} kind="pool" />
      </div>
      <div>
        <h1 className="text-2xl font-bold leading-tight">
          {view.multi && div ? <span className="text-navy/60">{view.divisionCode(div.id)} · </span> : null}
          {p.name}
        </h1>
        <p className="text-sm text-navy/70">
          {view.formatText(p.stageId)} · {view.courtsOf(ms).map((c) => c.name).join(", ") || "Courts TBD"} · {p.completed}/{p.total} played
        </p>
      </div>

      <Panel title="Standings" id="standings-h">
        {p.overridden && <p className="mb-2 rounded bg-buzz/15 px-2 py-1 text-sm">Order set by the organizers.</p>}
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

/** Compact schedule rows: number, teams (with scores), work team, time and court. */
export function ScheduleTable({ view, matches }: { view: View; matches: SnapMatch[] }) {
  return (
    <ol className="-mx-3 divide-y divide-navy/8">
      {matches.map((m) => {
        const w = winnerSide(view, m);
        const sets = (s: "a" | "b") => (m.sets.length ? m.sets.filter((x) => (s === "a" ? x.a > x.b : x.b > x.a)).length : null);
        const team = (s: "a" | "b") => {
          const id = s === "a" ? m.a : m.b;
          const { name, placeholder } = view.slotName(m, s);
          return (
            <span className={"flex items-center gap-2 " + (w === s ? "font-bold" : "")}>
              <span className="min-w-0 flex-1 truncate">
                {id ? (
                  <Link prefetch={false} href={hrefs.team(view, id)} className="underline-offset-2 hover:underline">
                    {name}
                  </Link>
                ) : (
                  <span className={placeholder ? "italic text-navy/55" : ""}>{name}</span>
                )}
              </span>
              {sets(s) !== null && <span className="tabular-nums">{sets(s)}</span>}
            </span>
          );
        };
        return (
          <li key={m.id} className={"flex gap-3 px-3 py-2 " + (m.status === "live" ? "bg-azalea/5" : "")}>
            <span className="w-10 shrink-0 pt-0.5 text-xs font-bold text-navy/60">M{m.number}</span>
            <span className="flex min-w-0 flex-1 flex-col text-sm">
              {team("a")}
              {team("b")}
              {m.work && (
                <span className="mt-0.5 flex items-center gap-1 text-xs text-navy/65">
                  <WhistleIcon className="size-3.5" /> {view.teamName(m.work)}
                </span>
              )}
            </span>
            <span className="flex shrink-0 flex-col items-end gap-0.5 text-right text-xs">
              <span className="font-semibold">{m.status === "live" ? "Now" : timeText(view, m)}</span>
              {m.courtId && <span className="text-navy/65">{shortCourt(view.courtName(m.courtId))}</span>}
              <StatusPills view={view} m={m} />
            </span>
            <MatchMenu view={view} m={m} />
          </li>
        );
      })}
    </ol>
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
  const cls = "flex min-h-10 items-center gap-1 rounded-full border border-navy/20 bg-white px-3 text-sm font-semibold hover:border-navy/50";
  return (
    <span className="flex gap-2">
      {prev && (
        <Link prefetch={false} href={href(prev.id)} className={cls} aria-label={`Previous: ${prev.name}`}>
          <ChevronLeft className="size-4" />
          {prev.name}
        </Link>
      )}
      {next && (
        <Link prefetch={false} href={href(next.id)} className={cls} aria-label={`Next: ${next.name}`}>
          {next.name}
          <ChevronRight className="size-4" />
        </Link>
      )}
    </span>
  );
}
