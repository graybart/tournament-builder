"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SnapMatch } from "@/lib/snapshot";
import type { View } from "@/lib/publicView";
import { formatTime, zonedDate } from "@/lib/time";
import { useLive } from "./LiveProvider";
import { Empty, MatchCard, MatchMenu, PageTitle, Segmented, hrefs, shortCourt, winnerSide } from "./bits";
import { SearchIcon, TvIcon } from "./icons";

const ROW_H = 100;
const LABEL_W = 64;
const HEADER_H = 28;
const MIN = 60_000;

/**
 * Court grid like Otto: courts down the side, time across the top, each match a card placed at
 * its (estimated) time. Filters: day, division, team search, and zoom (15- or 45-minute columns).
 */
export function GridView() {
  const { view, snap } = useLive();
  const scroller = useRef<HTMLDivElement>(null);
  const days = useMemo(() => {
    const set = new Set<string>();
    for (const m of snap.matches) {
      const d = view.startOf(m);
      if (d) set.add(zonedDate(d, view.tz));
    }
    return [...set].sort();
  }, [snap.matches, view]);
  const today = zonedDate(view.now, view.tz);
  const [day, setDay] = useState<string>(() => (days.includes(today) ? today : (days[0] ?? today)));
  const [div, setDiv] = useState<number>(0);
  const [q, setQ] = useState("");
  const [zoom, setZoom] = useState<15 | 45>(15);
  const pxPerMin = zoom === 15 ? 4.4 : 2.2;

  const dayMatches = snap.matches.filter((m) => {
    const d = view.startOf(m);
    if (!d || zonedDate(d, view.tz) !== day) return false;
    return !div || view.stageById.get(m.stageId)?.divisionId === div;
  });

  // Time window: earliest start to latest end, snapped to the column size.
  const starts = dayMatches.map((m) => view.startOf(m)!.getTime());
  const ends = dayMatches.map((m) => view.endOf(m)?.getTime() ?? 0);
  const step = zoom * MIN;
  const t0 = starts.length ? Math.floor(Math.min(...starts) / step) * step : 0;
  const t1 = ends.length ? Math.ceil(Math.max(...ends) / step) * step : 0;
  const width = Math.max(0, (t1 - t0) / MIN) * pxPerMin;
  const usedCourts = new Set(dayMatches.map((m) => m.courtId));
  const courts = snap.courts.filter((c) => usedCourts.has(c.id));
  const nowX = view.now.getTime() >= t0 && view.now.getTime() <= t1 ? ((view.now.getTime() - t0) / MIN) * pxPerMin : null;

  const query = q.trim().toLowerCase();
  const hit = (m: SnapMatch) =>
    !query || [m.a, m.b, m.work].some((id) => id && view.teamName(id).toLowerCase().includes(query)) || `m${m.number}` === query;

  // Scroll to "now" (or the first live match) when the grid first appears.
  const scrolled = useRef(false);
  useEffect(() => {
    if (scrolled.current || !scroller.current || nowX === null) return;
    scrolled.current = true;
    scroller.current.scrollLeft = Math.max(0, nowX - 80);
  }, [nowX]);

  const ticks: number[] = [];
  for (let t = t0; t <= t1; t += step) ticks.push(t);

  return (
    <div className="flex flex-col gap-3">
      <h1 className="sr-only">Court grid</h1>
      <div className="flex flex-wrap items-center gap-2">
        {days.length > 1 && (
          <label className="w-36">
            <span className="sr-only">Day</span>
            <select value={day} onChange={(e) => setDay(e.target.value)} className="min-h-10 text-sm">
              {days.map((d) => (
                <option key={d} value={d}>
                  {new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`))}
                </option>
              ))}
            </select>
          </label>
        )}
        {view.multi && (
          <label className="w-36">
            <span className="sr-only">Division</span>
            <select value={div} onChange={(e) => setDiv(Number(e.target.value))} className="min-h-10 text-sm">
              <option value={0}>All divisions</option>
              {snap.divisions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="relative min-w-40 flex-1">
          <span className="sr-only">Find a team</span>
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-navy/45" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a team" className="min-h-10 rounded-full border-navy/20 pl-9 text-sm" />
        </label>
        <div className="w-36">
          <Segmented
            size="sm"
            label="Zoom"
            value={zoom}
            onChange={setZoom}
            options={[
              { value: 15, label: "15 min" },
              { value: 45, label: "45 min" },
            ]}
          />
        </div>
      </div>

      {!dayMatches.length ? (
        <Empty>No matches scheduled{div ? " for this division" : ""} on this day.</Empty>
      ) : (
        <div ref={scroller} className="-mx-4 overflow-x-auto overscroll-x-contain border-y border-navy/12 bg-white sm:mx-0 sm:rounded-xl sm:border">
          <div className="relative" style={{ width: LABEL_W + width + 8, height: HEADER_H + courts.length * ROW_H }}>
            {/* time header */}
            <div className="sticky top-0 z-10 flex h-7 border-b border-navy/12 bg-white" style={{ marginLeft: LABEL_W }}>
              {ticks.map((t) => (
                <span key={t} className="absolute top-1.5 -translate-x-1/2 text-[11px] font-semibold whitespace-nowrap text-navy/60" style={{ left: LABEL_W + ((t - t0) / MIN) * pxPerMin }}>
                  {formatTime(new Date(t), view.tz).replace(" AM", "a").replace(" PM", "p")}
                </span>
              ))}
            </div>
            {/* column lines */}
            {ticks.map((t) => (
              <span key={t} aria-hidden className="absolute bottom-0 border-l border-dashed border-navy/10" style={{ left: LABEL_W + ((t - t0) / MIN) * pxPerMin, top: HEADER_H }} />
            ))}
            {nowX !== null && (
              <span aria-hidden className="absolute bottom-0 z-[5] w-0.5 bg-azalea" style={{ left: LABEL_W + nowX, top: HEADER_H - 4 }} title="Now" />
            )}
            {courts.map((c, i) => (
              <div key={c.id} className="absolute inset-x-0 border-b border-navy/8" style={{ top: HEADER_H + i * ROW_H, height: ROW_H }}>
                <Link
                  prefetch={false}
                  href={hrefs.court(view, c.id)}
                  className="sticky left-0 z-[6] flex h-full flex-col items-center justify-center gap-0.5 border-r border-navy/12 bg-diploma text-center text-xs font-bold"
                  style={{ width: LABEL_W }}
                >
                  {shortCourt(c.name)}
                  {c.stream && <TvIcon className="size-3.5 text-bright-blue" />}
                </Link>
                {dayMatches
                  .filter((m) => m.courtId === c.id)
                  .map((m) => {
                    const s = view.startOf(m)!.getTime();
                    const e = view.endOf(m)!.getTime();
                    return (
                      <div
                        key={m.id}
                        className="absolute top-1.5"
                        style={{ left: LABEL_W + ((s - t0) / MIN) * pxPerMin + 2, width: Math.max(80, ((e - s) / MIN) * pxPerMin - 4), height: ROW_H - 12 }}
                      >
                        <GridCard view={view} m={m} dim={!hit(m)} found={!!query && hit(m)} compact={zoom === 45} />
                      </div>
                    );
                  })}
              </div>
            ))}
          </div>
        </div>
      )}
      <p className="text-xs text-navy/60">Times with ~ are estimates and move as courts run early or late. Tap a court for its full list.</p>
    </div>
  );
}

function GridCard({ view, m, dim, found, compact }: { view: View; m: SnapMatch; dim: boolean; found: boolean; compact: boolean }) {
  const w = winnerSide(view, m);
  const stream = view.streamOf(m);
  const tone =
    m.status === "live" ? "border-azalea bg-azalea/[0.06]" : m.status === "final" ? "border-navy/15 bg-navy/[0.03]" : "border-navy/20 bg-white";
  const label = `${view.multi ? `${view.divisionCode(view.stageById.get(m.stageId)?.divisionId)} ` : ""}${m.poolId ? (view.poolById.get(m.poolId)?.name.replace(/^Pool /, "P") ?? "") : view.stageById.get(m.stageId)?.name ?? ""}`;
  const line = (side: "a" | "b") => {
    const { name, placeholder } = view.slotName(m, side);
    const won = m.sets.filter((x) => (side === "a" ? x.a > x.b : x.b > x.a)).length;
    return (
      <span className={"flex items-center gap-1 " + (w === side ? "font-bold" : "")}>
        <span className={"min-w-0 flex-1 truncate " + (placeholder ? "italic text-navy/55" : "")}>{name}</span>
        {m.sets.length > 0 && <span className="tabular-nums">{won}</span>}
      </span>
    );
  };
  const end = view.endOf(m);
  return (
    <article
      className={`flex h-full flex-col rounded-md border-2 px-1.5 py-1 text-xs shadow-sm transition-opacity ${tone} ${dim ? "opacity-30" : ""} ${found ? "ring-2 ring-gold" : ""}`}
      aria-label={`Match ${m.number}`}
    >
      <span className="flex items-center gap-1">
        <span className="font-bold">M{m.number}</span>
        {!compact && <span className="min-w-0 flex-1 truncate text-navy/60">{label}</span>}
        {compact && <span className="flex-1" />}
        {m.status === "live" && <span className="rounded bg-azalea px-1 text-[10px] font-bold text-white">LIVE</span>}
        {stream && (
          <a href={stream} target="_blank" rel="noopener noreferrer" aria-label={`Stream match ${m.number}`} className="text-bright-blue">
            <TvIcon className="size-3.5" />
          </a>
        )}
        <MatchMenu view={view} m={m} />
      </span>
      {line("a")}
      {line("b")}
      {!compact && (
        <span className="mt-auto truncate text-[10px] text-navy/55">
          {m.status === "final" ? "Final" : m.status === "live" ? "Playing" : `${view.isEstimate(m) ? "~" : ""}${formatTime(view.startOf(m), view.tz)}`}
          {end && m.status !== "final" ? ` – ${formatTime(end, view.tz)}` : ""}
        </span>
      )}
    </article>
  );
}

/** One court's queue: on now, coming up, completed. */
export function CourtView({ courtId }: { courtId: number }) {
  const { view } = useLive();
  const court = view.courtById.get(courtId);
  if (!court) return <Empty>Court not found.</Empty>;
  const q = view.courtQueue(courtId);
  const { now } = view.nowAndNext(courtId);
  const upcoming = q.filter((m) => m.status !== "final" && m !== now);
  const done = q.filter((m) => m.status === "final");
  return (
    <div className="flex flex-col gap-5">
      <PageTitle
        sub={`${upcoming.length + (now ? 1 : 0)} to play · ${done.length} final`}
        right={
          court.stream ? (
            <a href={court.stream} target="_blank" rel="noopener noreferrer" className="btn-secondary btn-sm">
              <TvIcon className="size-4" /> Watch
            </a>
          ) : undefined
        }
      >
        {court.name}
      </PageTitle>
      {now && (
        <section aria-labelledby="cn" className="flex flex-col gap-2">
          <h2 id="cn" className="text-sm font-bold uppercase tracking-wide text-navy/65">
            {now.status === "live" ? "On court now" : "Up next"}
          </h2>
          <MatchCard view={view} m={now} showCourt={false} />
        </section>
      )}
      <section aria-labelledby="cu" className="flex flex-col gap-2">
        <h2 id="cu" className="text-sm font-bold uppercase tracking-wide text-navy/65">
          Coming up
        </h2>
        {upcoming.length ? upcoming.map((m) => <MatchCard key={m.id} view={view} m={m} showCourt={false} />) : <Empty>Nothing else scheduled on this court.</Empty>}
      </section>
      {done.length > 0 && (
        <details>
          <summary className="flex min-h-12 cursor-pointer items-center text-sm font-bold uppercase tracking-wide text-navy/65">Completed ({done.length})</summary>
          <div className="mt-2 flex flex-col gap-2">
            {done
              .slice()
              .reverse()
              .map((m) => (
                <MatchCard key={m.id} view={view} m={m} showCourt={false} />
              ))}
          </div>
        </details>
      )}
    </div>
  );
}
