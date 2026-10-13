"use client";

import Link from "next/link";
import type { SnapMatch } from "@/lib/snapshot";
import type { View } from "@/lib/publicView";
import { formatDayTime, formatTime } from "@/lib/time";

export function base(view: View) {
  return `/${view.snap.tournament.slug}`;
}

/** "~10:40 AM" for estimates, "10:32 AM" once started. Adds the weekday for multi-day events. */
export function timeText(view: View, m: SnapMatch): string {
  const d = view.startOf(m);
  if (!d) return "TBD";
  const multi = view.snap.tournament.startDate !== view.snap.tournament.endDate;
  const t = multi ? formatDayTime(d, view.tz) : formatTime(d, view.tz);
  return view.isEstimate(m) ? `~${t}` : t;
}

export function StatusPills({ view, m }: { view: View; m: SnapMatch }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {m.status === "live" && <span className="rounded bg-azalea px-1.5 text-xs font-bold uppercase leading-5 text-white">Live</span>}
      {m.status === "final" && <span className="rounded bg-lawn px-1.5 text-xs font-bold uppercase leading-5 text-white">Final</span>}
      {view.isUpdated(m) && <span className="rounded bg-buzz px-1.5 text-xs font-bold uppercase leading-5 text-navy">Updated</span>}
      {m.review && <span className="rounded border border-navy/40 px-1.5 text-xs font-bold uppercase leading-5">Under review</span>}
    </span>
  );
}

/** A match with both teams, set scores, court, and time. Team names link to team pages. */
export function MatchCard({
  view,
  m,
  highlightTeamId,
  showCourt = true,
  showLabel = true,
  role,
}: {
  view: View;
  m: SnapMatch;
  highlightTeamId?: number;
  showCourt?: boolean;
  showLabel?: boolean;
  role?: "work";
}) {
  const winner = (() => {
    if (m.status !== "final" || !m.sets.length) return null;
    const a = m.sets.filter((s) => s.a > s.b).length;
    const b = m.sets.filter((s) => s.b > s.a).length;
    const stage = view.stageById.get(m.stageId);
    if (stage?.format.mode === "fixed_sets" && a === b) return null;
    return a > b ? "a" : "b";
  })();
  const side = (s: "a" | "b") => {
    const id = s === "a" ? m.a : m.b;
    const { name, placeholder } = view.slotName(m, s);
    const mine = !!highlightTeamId && id === highlightTeamId;
    return (
      <div className={"flex min-h-11 items-center gap-2 px-3 " + (mine ? "bg-lightgold/35 " : "") + (winner === s ? "font-bold" : "")}>
        <span className="min-w-0 flex-1 truncate">
          {id && !mine ? (
            <Link prefetch={false} href={`${base(view)}/teams/${id}`} className="underline-offset-2 hover:underline">
              {name}
            </Link>
          ) : (
            <span className={placeholder ? "italic text-navy/60" : ""}>{name}</span>
          )}
          {winner === s && <span className="sr-only"> (won)</span>}
        </span>
        <span className="flex gap-2.5 tabular-nums">
          {m.sets.map((x, i) => {
            const v = s === "a" ? x.a : x.b;
            const o = s === "a" ? x.b : x.a;
            return (
              <span key={i} className={v > o ? "font-bold" : "text-navy/55"}>
                {v}
              </span>
            );
          })}
        </span>
      </div>
    );
  };
  const border = m.status === "live" ? "border-azalea" : view.isUpdated(m) ? "border-buzz" : "border-navy/15";
  return (
    <article className={"overflow-hidden rounded-lg border-2 bg-white " + border} aria-label={`Match ${m.number}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 bg-diploma px-3 py-1.5 text-sm">
        <span className="font-bold">M{m.number}</span>
        <span className="font-semibold">{m.status === "live" ? "Now" : timeText(view, m)}</span>
        {showCourt && (
          <Link prefetch={false} href={m.courtId ? `${base(view)}/courts/${m.courtId}` : "#"} className="text-navy/80 underline-offset-2 hover:underline">
            {view.courtName(m.courtId)}
          </Link>
        )}
        {showLabel && <span className="truncate text-navy/70">{view.label(m)}</span>}
        <span className="ml-auto">
          <StatusPills view={view} m={m} />
        </span>
      </div>
      {role === "work" && (
        <div className="bg-campanile/10 px-3 py-1 text-sm font-semibold text-navy">
          {view.teamName(highlightTeamId ?? null)} works this match
        </div>
      )}
      {side("a")}
      <div className="border-t border-navy/10" />
      {side("b")}
      {m.work && role !== "work" && (
        <div className="border-t border-navy/10 px-3 py-1 text-xs text-navy/70">
          Work:{" "}
          {m.work === highlightTeamId ? (
            <strong>{view.teamName(m.work)}</strong>
          ) : (
            <Link prefetch={false} href={`${base(view)}/teams/${m.work}`} className="underline-offset-2 hover:underline">
              {view.teamName(m.work)}
            </Link>
          )}
        </div>
      )}
    </article>
  );
}

export function PageTitle({ children, sub }: { children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="mb-4">
      <h1 className="text-2xl font-bold leading-tight">{children}</h1>
      {sub && <p className="mt-0.5 text-navy/70">{sub}</p>}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg border-2 border-dashed border-navy/20 p-4 text-center text-navy/70">{children}</p>;
}
