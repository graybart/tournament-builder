"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { SnapMatch } from "@/lib/snapshot";
import type { TeamRecord, View } from "@/lib/publicView";
import { formatDayTime, formatTime } from "@/lib/time";
import { DotsVIcon, TvIcon, VolleyballIcon, WhistleIcon } from "./icons";

export function base(view: View) {
  return `/${view.snap.tournament.slug}`;
}

export const hrefs = {
  team: (view: View, id: number) => `${base(view)}/teams/${id}`,
  pool: (view: View, id: number) => `${base(view)}/pools/${id}`,
  stage: (view: View, id: number) => `${base(view)}/brackets/${id}`,
  division: (view: View, id: number) => `${base(view)}/divisions/${id}`,
  court: (view: View, id: number) => `${base(view)}/courts/${id}`,
};

/** "~10:40 AM" for estimates, "10:32 AM" once started. Adds the weekday for multi-day events. */
export function timeText(view: View, m: SnapMatch): string {
  const d = view.startOf(m);
  if (!d) return "TBD";
  const t = view.multiDay ? formatDayTime(d, view.tz) : formatTime(d, view.tz);
  return view.isEstimate(m) ? `~${t}` : t;
}

/** Short court name for tight spaces: "Court 3" → "Ct 3". */
export function shortCourt(name: string) {
  return name.replace(/^court\s*/i, "Ct ");
}

/** Where a match belongs: its pool or bracket page. */
export function matchHome(view: View, m: SnapMatch): { href: string; label: string } {
  if (m.poolId) return { href: hrefs.pool(view, m.poolId), label: `View ${view.poolById.get(m.poolId)?.name ?? "pool"}` };
  const s = view.stageById.get(m.stageId);
  return { href: hrefs.stage(view, m.stageId), label: `View ${s?.name ?? "bracket"}` };
}

/** Which side won a final match (null for splits and unfinished). */
export function winnerSide(view: View, m: SnapMatch): "a" | "b" | null {
  if (m.status !== "final" || !m.sets.length) return null;
  const a = m.sets.filter((s) => s.a > s.b).length;
  const b = m.sets.filter((s) => s.b > s.a).length;
  if (a === b) return null;
  void view;
  return a > b ? "a" : "b";
}

export function Chip({ children, tone = "plain", className = "" }: { children: React.ReactNode; tone?: "plain" | "navy" | "gold" | "live" | "final" | "warn"; className?: string }) {
  const tones = {
    plain: "bg-navy/8 text-navy",
    navy: "bg-navy text-white",
    gold: "bg-lightgold/70 text-navy",
    live: "bg-azalea text-white",
    final: "bg-lawn text-white",
    warn: "bg-buzz text-navy",
  } as const;
  return <span className={`inline-flex items-center gap-1 rounded px-1.5 text-xs font-bold leading-5 whitespace-nowrap ${tones[tone]} ${className}`}>{children}</span>;
}

export function StatusPills({ view, m }: { view: View; m: SnapMatch }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {m.status === "live" && <Chip tone="live">LIVE</Chip>}
      {m.status === "final" && <Chip tone="final">FINAL</Chip>}
      {m.status === "scheduled" && view.stageById.get(m.stageId)?.type === "bracket" && view.bracketStatus(m.stageId) === "projected" && (
        <Chip tone="warn">PROJECTED</Chip>
      )}
      {view.isUpdated(m) && <Chip tone="warn">UPDATED</Chip>}
      {m.review && <Chip className="border border-navy/40 bg-white">UNDER REVIEW</Chip>}
    </span>
  );
}

/** "3-1" or "3-1-1" (splits), with sets "7-3". */
export function recordText(r: TeamRecord) {
  return `${r.wins}-${r.losses}${r.splits ? `-${r.splits}` : ""}`;
}
export function pointPct(r: TeamRecord) {
  const t = r.pointsFor + r.pointsAgainst;
  return t ? `${((r.pointsFor / t) * 100).toFixed(1)}%` : "—";
}

/** The ⋮ menu on a match: teams, its pool/bracket, and a stream link when there is one. */
export function MatchMenu({ view, m, light }: { view: View; m: SnapMatch; light?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  const home = matchHome(view, m);
  const stream = view.streamOf(m);
  const item = "flex min-h-11 items-center gap-2 px-3 text-sm hover:bg-navy/5";
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={`More for match ${m.number}`}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        className={"-m-1 flex size-9 items-center justify-center rounded-full " + (light ? "hover:bg-white/15" : "hover:bg-navy/10")}
      >
        <DotsVIcon className="size-4" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-9 z-50 w-56 overflow-hidden rounded-lg border border-navy/15 bg-white py-1 text-navy shadow-lg">
          {[m.a, m.b].map((id, i) =>
            id ? (
              <Link key={i} role="menuitem" prefetch={false} href={hrefs.team(view, id)} className={item}>
                <VolleyballIcon className="size-4 text-navy/60" />
                <span className="truncate">{view.teamName(id)}</span>
              </Link>
            ) : null,
          )}
          <Link role="menuitem" prefetch={false} href={home.href} className={item}>
            <span className="w-4" />
            {home.label}
          </Link>
          {m.courtId && (
            <Link role="menuitem" prefetch={false} href={hrefs.court(view, m.courtId)} className={item}>
              <span className="w-4" />
              {view.courtName(m.courtId)} schedule
            </Link>
          )}
          {stream && (
            <a role="menuitem" href={stream} target="_blank" rel="noopener noreferrer" className={item + " font-semibold text-bright-blue"}>
              <TvIcon className="size-4" />
              Stream match
            </a>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * One match as a compact card: number, time and court on top; both teams with set scores;
 * work team underneath. `focusTeamId` highlights that team.
 */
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
  const winner = winnerSide(view, m);
  const stream = view.streamOf(m);
  const side = (s: "a" | "b") => {
    const id = s === "a" ? m.a : m.b;
    const { name, placeholder } = view.slotName(m, s);
    const mine = !!highlightTeamId && id === highlightTeamId;
    return (
      <div className={"flex min-h-10 items-center gap-2 px-3 " + (mine ? "bg-lightgold/35 " : "") + (winner === s ? "font-bold" : "")}>
        <span className="min-w-0 flex-1 truncate">
          {id && !mine ? (
            <Link prefetch={false} href={hrefs.team(view, id)} className="underline-offset-2 hover:underline">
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
  const border = m.status === "live" ? "border-azalea" : view.isUpdated(m) ? "border-buzz" : "border-navy/12";
  return (
    <article className={"rounded-lg border-2 bg-white shadow-sm " + border} aria-label={`Match ${m.number}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-t-md bg-navy/[0.04] px-3 py-1 text-sm">
        <span className="font-bold">M{m.number}</span>
        <span className="font-semibold">{m.status === "live" ? "Now" : timeText(view, m)}</span>
        {showCourt && m.courtId && (
          <Link prefetch={false} href={hrefs.court(view, m.courtId)} className="text-navy/80 underline-offset-2 hover:underline">
            {view.courtName(m.courtId)}
          </Link>
        )}
        {showLabel && (
          <span className="truncate text-navy/65">
            {view.multi ? `${view.divisionCode(view.stageById.get(m.stageId)?.divisionId)} · ` : ""}
            {view.label(m)}
          </span>
        )}
        <span className="ml-auto flex items-center gap-1">
          <StatusPills view={view} m={m} />
          {stream && <TvIcon className="size-4 text-bright-blue" />}
          <MatchMenu view={view} m={m} />
        </span>
      </div>
      {role === "work" && (
        <div className="flex items-center gap-1.5 bg-campanile/10 px-3 py-1 text-sm font-semibold">
          <WhistleIcon className="size-4" /> {view.teamName(highlightTeamId ?? null)} works this match
        </div>
      )}
      {side("a")}
      <div className="border-t border-navy/10" />
      {side("b")}
      {m.work && role !== "work" && (
        <div className="flex items-center gap-1.5 border-t border-navy/10 px-3 py-1 text-xs text-navy/70">
          <WhistleIcon className="size-3.5" />
          Work:{" "}
          {m.work === highlightTeamId ? (
            <strong>{view.teamName(m.work)}</strong>
          ) : (
            <Link prefetch={false} href={hrefs.team(view, m.work)} className="underline-offset-2 hover:underline">
              {view.teamName(m.work)}
            </Link>
          )}
        </div>
      )}
    </article>
  );
}

export function PageTitle({ children, sub, right }: { children: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <h1 className="text-2xl font-bold leading-tight">{children}</h1>
        {sub && <p className="mt-0.5 text-navy/70">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg border-2 border-dashed border-navy/20 bg-white/50 p-4 text-center text-navy/70">{children}</p>;
}

/** White card with a heading. */
export function Panel({ title, right, children, id }: { title: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; id?: string }) {
  return (
    <section aria-labelledby={id} className="rounded-xl border border-navy/12 bg-white shadow-sm">
      <div className="flex items-center gap-2 border-b border-navy/10 px-4 py-2.5">
        <h2 id={id} className="flex-1 text-base font-bold">
          {title}
        </h2>
        {right}
      </div>
      <div className="p-3">{children}</div>
    </section>
  );
}

/** Segmented tabs (buttons). */
export function Segmented<T extends string | number>({
  value,
  onChange,
  options,
  label,
  size = "md",
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: React.ReactNode }[];
  label: string;
  size?: "sm" | "md";
}) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto rounded-lg bg-navy/8 p-1">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          onClick={() => onChange(o.value)}
          className={
            "shrink-0 flex-1 rounded-md px-3 font-semibold whitespace-nowrap transition-colors " +
            (size === "sm" ? "min-h-9 text-sm " : "min-h-10 ") +
            (o.value === value ? "bg-white text-navy shadow-sm" : "text-navy/65 hover:text-navy")
          }
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
