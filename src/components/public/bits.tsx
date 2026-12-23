"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, ChevronsDownUp, ChevronsUpDown, ClipboardList, EllipsisVertical, Info, ExternalLink, LayoutList, MapPin, MonitorPlay, Radio, Volleyball } from "lucide-react";
import type { SnapMatch } from "@/lib/snapshot";
import type { TeamRecord, View } from "@/lib/publicView";
import { formatDayTime, formatTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BoardChip } from "@/components/BoardDisplay";
import { useLiveBoards } from "./useLiveBoards";

export function base(view: View) {
  return `/${view.snap.tournament.slug}`;
}

export const hrefs = {
  team: (view: View, id: number) => `${base(view)}/teams/${id}`,
  match: (view: View, id: number) => `${base(view)}/matches/${id}`,
  pool: (view: View, id: number) => `${base(view)}/pools/${id}`,
  stage: (view: View, id: number) => `${base(view)}/brackets/${id}`,
  division: (view: View, id: number) => `${base(view)}/divisions/${id}`,
  court: (view: View, id: number) => `${base(view)}/courts/${id}`,
  grid: (view: View) => `${base(view)}/grid`,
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
  if (m.poolId)
    return {
      href: hrefs.pool(view, m.poolId),
      label: `View ${view.poolById.get(m.poolId)?.name ?? "pool"}`,
    };
  const s = view.stageById.get(m.stageId);
  return {
    href: hrefs.stage(view, m.stageId),
    label: `View ${s?.name ?? "bracket"}`,
  };
}

/** Which side won a final match (null for splits and unfinished). */
export function winnerSide(m: SnapMatch): "a" | "b" | null {
  if (m.status !== "final" || !m.sets.length) return null;
  const a = m.sets.filter((s) => s.a > s.b).length;
  const b = m.sets.filter((s) => s.b > s.a).length;
  if (a === b) return null;
  return a > b ? "a" : "b";
}

export function StatusBadges({ view, m }: { view: View; m: SnapMatch }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {m.status === "live" && <Badge variant="live">LIVE</Badge>}
      {m.status === "final" && <Badge variant="success">FINAL</Badge>}
      {view.isUpdated(m) && <Badge variant="warning">UPDATED</Badge>}
      {m.review && <Badge variant="outline">UNDER REVIEW</Badge>}
    </span>
  );
}

/** "3-1" or "3-1-1" (splits). */
export function recordText(r: TeamRecord) {
  return `${r.wins}-${r.losses}${r.splits ? `-${r.splits}` : ""}`;
}
export function pointPct(r: TeamRecord) {
  const t = r.pointsFor + r.pointsAgainst;
  return t ? `${((r.pointsFor / t) * 100).toFixed(1)}%` : "—";
}

/** The ⋮ menu on a match: teams, its pool/bracket, the court, and a stream link when there is one. */
export function MatchMenu({ view, m, className }: { view: View; m: SnapMatch; className?: string }) {
  const home = matchHome(view, m);
  const stream = view.streamOf(m);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-xs" aria-label={`More for match ${m.number}`} className={cn("-my-1 text-muted-foreground", className)}>
          <EllipsisVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {!m.ph && (
          <DropdownMenuItem asChild>
            <Link prefetch={false} href={hrefs.match(view, m.id)}>
              <Info />
              Match details
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuLabel>Match {m.number}</DropdownMenuLabel>
        {[m.a, m.b].map((id, i) =>
          id ? (
            <DropdownMenuItem key={i} asChild>
              <Link prefetch={false} href={hrefs.team(view, id)}>
                <Volleyball />
                <span className="truncate">{view.teamName(id)}</span>
              </Link>
            </DropdownMenuItem>
          ) : null,
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link prefetch={false} href={home.href}>
            <LayoutList />
            {home.label}
          </Link>
        </DropdownMenuItem>
        {m.courtId && (
          <DropdownMenuItem asChild>
            <Link prefetch={false} href={hrefs.court(view, m.courtId)}>
              <MapPin />
              {view.courtName(m.courtId)} schedule
            </Link>
          </DropdownMenuItem>
        )}
        {stream && (
          <DropdownMenuItem asChild className="font-semibold text-link">
            <a href={stream} target="_blank" rel="noopener noreferrer">
              <MonitorPlay className="text-link" />
              Stream match
              <ExternalLink className="ml-auto size-3.5" />
            </a>
          </DropdownMenuItem>
        )}
        {m.status !== "final" && m.courtId && view.courtById.get(m.courtId)?.score && (
          <DropdownMenuItem asChild className="font-semibold text-link">
            <a href={view.courtById.get(m.courtId)!.score!} target="_blank" rel="noopener noreferrer">
              <Radio className="text-link" />
              Live score ({view.courtName(m.courtId)})
              <ExternalLink className="ml-auto size-3.5" />
            </a>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Set scores for one side, winners bold. */
export function SetScores({ m, side, className }: { m: SnapMatch; side: "a" | "b"; className?: string }) {
  return (
    <span className={cn("flex gap-2.5 tabular-nums", className)}>
      {m.sets.map((x, i) => {
        const v = side === "a" ? x.a : x.b;
        const o = side === "a" ? x.b : x.a;
        return (
          <span key={i} className={v > o ? "font-bold" : "text-muted-foreground"}>
            {v}
          </span>
        );
      })}
    </span>
  );
}

export function TeamLink({ view, id, children, className }: { view: View; id: number; children: React.ReactNode; className?: string }) {
  return (
    <Link prefetch={false} href={hrefs.team(view, id)} className={cn("underline-offset-2 hover:underline", className)}>
      {children}
    </Link>
  );
}

/**
 * One match: number, time, court and label on top; both teams with set scores; the work team
 * underneath. `highlightTeamId` marks that team's row.
 */
/** "Winner → Silver (M41) · Loser → Bronze (M45)" for a match whose teams go on to other brackets. */
export function ExitsLine({ view, m, className }: { view: View; m: SnapMatch; className?: string }) {
  const exits = view.exitsOf(m.id);
  if (!exits.length) return null;
  return (
    <div className={cn("relative z-10 flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t px-3 py-1.5 text-xs text-muted-foreground", className)}>
      {exits.map((e) => (
        <span key={`${e.result}-${e.stage.id}-${e.seed}`} className="flex items-center gap-1">
          <ArrowRight className="size-3.5" aria-hidden />
          {e.result === "winner" ? "Winner" : "Loser"} to{" "}
          <Link prefetch={false} href={hrefs.stage(view, e.stage.id)} className="font-semibold text-link underline-offset-2 hover:underline">
            {e.stage.name}
          </Link>
          {e.match && <span>(M{e.match.number})</span>}
        </span>
      ))}
    </div>
  );
}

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
  const winner = winnerSide(m);
  const stream = view.streamOf(m);
  // Live score from the court's scoreboard, when it's scoring this match (team A first).
  const { forMatch } = useLiveBoards();
  const board = forMatch(m);
  const side = (s: "a" | "b") => {
    const id = s === "a" ? m.a : m.b;
    const { name, placeholder } = view.slotName(m, s);
    const mine = !!highlightTeamId && id === highlightTeamId;
    return (
      <div className={cn("flex min-h-10 items-center gap-2 px-3", mine && "bg-gold-soft/70", winner === s && "font-bold")}>
        <span className="min-w-0 flex-1 truncate">
          {id && !mine ? (
            <TeamLink view={view} id={id} className="relative z-10">
              {name}
            </TeamLink>
          ) : (
            <span className={cn(placeholder && "text-muted-foreground italic")}>{name}</span>
          )}
          {winner === s && <span className="sr-only"> (won)</span>}
        </span>
        <SetScores m={m} side={s} />
      </div>
    );
  };
  return (
    <article
      aria-label={`Match ${m.number}`}
      className={cn(
        "relative overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs transition-colors has-[>a:hover]:bg-accent/40",
        // Played matches are tinted so what's coming stands out.
        m.status === "final" && !m.ph && "bg-muted/50 text-muted-foreground",
        m.status === "live" && "border-live ring-1 ring-live/40",
        view.isUpdated(m) && m.status !== "live" && "border-warning",
      )}
    >
      {/* The whole card opens the match page; links and buttons inside sit above it. */}
      {!m.ph && <Link prefetch={false} href={hrefs.match(view, m.id)} className="absolute inset-0" aria-label={`Match ${m.number} details`} />}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b bg-muted/60 px-3 py-1.5 text-sm">
        <span className="font-bold">M{m.number}</span>
        <span className="font-semibold">{m.status === "live" ? "Now" : timeText(view, m)}</span>
        {showCourt && m.courtId && (
          <Link prefetch={false} href={hrefs.court(view, m.courtId)} className="relative z-10 text-muted-foreground underline-offset-2 hover:underline">
            {view.courtName(m.courtId)}
          </Link>
        )}
        {showLabel && (
          <span className="truncate text-muted-foreground">
            {view.multi ? `${view.divisionCode(view.stageById.get(m.stageId)?.divisionId)} · ` : ""}
            {view.label(m)}
          </span>
        )}
        <span className="relative z-10 ml-auto flex items-center gap-1">
          <StatusBadges view={view} m={m} />
          {stream && <MonitorPlay className="size-4 text-link" aria-label="Streamed" />}
          <MatchMenu view={view} m={m} />
        </span>
      </div>
      {board && (
        <div className="flex items-center justify-between gap-2 border-b bg-live/5 px-3 py-1">
          <span className="flex items-center gap-2">
            <Badge variant="live" className="h-5 px-1.5 text-[10px]">
              LIVE
            </Badge>
            <BoardChip board={board} className="bg-transparent px-0" />
          </span>
          <span className="text-[11px] text-muted-foreground">Court scoreboard</span>
        </div>
      )}
      {role === "work" && (
        <div className="flex items-center gap-1.5 bg-accent px-3 py-1 text-sm font-semibold text-accent-foreground">
          <ClipboardList className="size-4" /> {view.teamName(highlightTeamId ?? null)} works this match
        </div>
      )}
      {side("a")}
      <div className="border-t" />
      {side("b")}
      {!m.work && m.workLabel && (
        <div className="flex items-center gap-1.5 border-t px-3 py-1.5 text-xs text-muted-foreground">
          <ClipboardList className="size-3.5" />
          Work: <span className="italic">{m.workLabel}</span>
        </div>
      )}
      {m.work && role !== "work" && (
        <div className="flex items-center gap-1.5 border-t px-3 py-1.5 text-xs text-muted-foreground">
          <ClipboardList className="size-3.5" />
          Work:{" "}
          {m.work === highlightTeamId ? (
            <strong className="text-foreground">{view.teamName(m.work)}</strong>
          ) : (
            <TeamLink view={view} id={m.work}>
              {view.teamName(m.work)}
            </TeamLink>
          )}
        </div>
      )}
      <ExitsLine view={view} m={m} />
    </article>
  );
}

export function PageTitle({ children, sub, right }: { children: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <h1 className="text-2xl leading-tight font-bold tracking-tight">{children}</h1>
        {sub && <p className="mt-0.5 text-sm text-muted-foreground">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function Empty({ children, icon }: { children: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed bg-card/50 p-6 text-center text-sm text-muted-foreground">
      {icon}
      {children}
    </div>
  );
}

/** A card with a heading. */
/** Panels on a page that can all be opened or closed at once (see CollapseAll). */
interface CollapseState {
  closed: Set<string>;
  toggle: (id: string) => void;
  setAll: (open: boolean) => void;
  register: (id: string) => () => void;
  count: number;
}
const CollapseContext = createContext<CollapseState | null>(null);

export function CollapseGroup({ children }: { children: React.ReactNode }) {
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const [count, setCount] = useState(0);
  const ids = useRef(new Set<string>());
  // Stable: panels register once on mount (a changing function would re-register them forever).
  const register = useCallback((id: string) => {
    ids.current.add(id);
    setCount(ids.current.size);
    return () => {
      ids.current.delete(id);
      setCount(ids.current.size);
    };
  }, []);
  const toggle = useCallback(
    (id: string) =>
      setClosed((c) => {
        const n = new Set(c);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
      }),
    [],
  );
  const setAll = useCallback((open: boolean) => setClosed(open ? new Set() : new Set(ids.current)), []);
  const value = useMemo<CollapseState>(() => ({ closed, count, toggle, setAll, register }), [closed, count, toggle, setAll, register]);
  return <CollapseContext.Provider value={value}>{children}</CollapseContext.Provider>;
}

/** "Expand all" / "Collapse all" for the panels in the surrounding CollapseGroup. */
export function CollapseAll({ className }: { className?: string }) {
  const g = useContext(CollapseContext);
  if (!g || g.count < 2) return null;
  return (
    <span className={cn("flex gap-1", className)}>
      <Button type="button" variant="ghost" size="sm" onClick={() => g.setAll(true)} disabled={g.closed.size === 0}>
        <ChevronsUpDown /> Expand all
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => g.setAll(false)} disabled={g.closed.size >= g.count}>
        <ChevronsDownUp /> Collapse all
      </Button>
    </span>
  );
}

/**
 * A titled card. Inside a CollapseGroup (and given an id) its title opens and closes it; `fold`
 * does the same with state kept by the caller.
 */
export function Panel({
  title,
  right,
  children,
  id,
  className,
  fold,
}: {
  title: React.ReactNode;
  right?: React.ReactNode;
  children: React.ReactNode;
  id?: string;
  className?: string;
  fold?: { open: boolean; toggle: () => void };
}) {
  const g = useContext(CollapseContext);
  const register = fold ? undefined : g?.register;
  useEffect(() => (register && id ? register(id) : undefined), [register, id]);
  const collapsible = !!fold || (!!g && !!id);
  const open = fold ? fold.open : !collapsible || !g!.closed.has(id!);
  const toggle = () => (fold ? fold.toggle() : g!.toggle(id!));
  return (
    <Card aria-labelledby={id} className={cn(open ? "gap-3" : "gap-0", className)} role="region">
      <CardHeader className={cn(open && "border-b")}>
        <CardTitle id={id} className="text-base">
          {collapsible ? (
            <button type="button" className="group flex w-full items-center gap-1.5 text-left" aria-expanded={open} onClick={toggle}>
              <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", !open && "-rotate-90")} aria-hidden />
              {title}
            </button>
          ) : (
            title
          )}
        </CardTitle>
        {right && <CardAction>{right}</CardAction>}
      </CardHeader>
      {open && <CardContent>{children}</CardContent>}
    </Card>
  );
}

/** Small uppercase section heading. */
export function SectionLabel({ children, id }: { children: React.ReactNode; id?: string }) {
  return (
    <h3 id={id} className="text-xs font-bold tracking-wider text-muted-foreground uppercase">
      {children}
    </h3>
  );
}

/** Segmented control built on shadcn Tabs (only the list; content is rendered by the caller). */
export function Segmented<T extends string | number>({
  value,
  onChange,
  options,
  label,
  size = "md",
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: React.ReactNode }[];
  label: string;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <Tabs value={String(value)} onValueChange={(v) => onChange(options.find((o) => String(o.value) === v)!.value)} className={className}>
      <TabsList aria-label={label} className={cn("justify-start", size === "sm" && "h-10")}>
        {options.map((o) => (
          <TabsTrigger key={String(o.value)} value={String(o.value)} className={cn(size === "sm" && "text-[13px]")}>
            {o.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
