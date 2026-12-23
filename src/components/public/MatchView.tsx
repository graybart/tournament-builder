"use client";

import Link from "next/link";
import { ChevronLeft, MonitorPlay } from "lucide-react";
import type { SnapMatch } from "@/lib/snapshot";
import type { MatchFormat } from "@/engine/types";
import type { View } from "@/lib/publicView";
import { describeFormat } from "@/lib/formats";
import { formatDayTime, formatTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { BoardPanel } from "@/components/BoardDisplay";
import { useLive } from "./LiveProvider";
import { Empty, PageTitle, StatusBadges, TeamLink, hrefs, matchHome, timeText, winnerSide } from "./bits";
import { useLiveBoards } from "./useLiveBoards";

/**
 * One match on its own page: the live scoreboard (or the final set scores) big, then when it was
 * scheduled, started, ended and finalized, and where it sits in the event.
 */
export function MatchView({ matchId }: { matchId: number }) {
  const { view } = useLive();
  const { forMatch } = useLiveBoards();
  const m = view.matchById.get(matchId);
  if (!m || m.ph) return <Empty>Match not found.</Empty>;
  const board = forMatch(m);
  const home = matchHome(view, m);
  const stage = view.stageById.get(m.stageId);
  const fmt = m.fmt ?? stage?.format;
  const work = view.workName(m);
  const stream = view.streamOf(m);
  const at = (iso: string | null | undefined) => {
    if (!iso) return null;
    const d = new Date(iso);
    return view.multiDay ? formatDayTime(d, view.tz) : formatTime(d, view.tz);
  };
  const minutes = m.start && m.end ? Math.round((new Date(m.end).getTime() - new Date(m.start).getTime()) / 60_000) : null;
  const scheduled = m.status === "scheduled" ? timeText(view, m) : at(m.notBefore ?? m.est);

  return (
    <div className="flex flex-col gap-5">
      <Button asChild variant="ghost" size="sm" className="-mb-3 -ml-2 self-start text-muted-foreground">
        <Link prefetch={false} href={home.href}>
          <ChevronLeft /> {home.label.replace(/^View /, "")}
        </Link>
      </Button>
      <PageTitle
        sub={
          <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
            {view.multi && stage && <span>{view.divisionCode(stage.divisionId)}</span>}
            <span>{view.label(m)}</span>
            <StatusBadges view={view} m={m} />
          </span>
        }
        right={
          stream ? (
            <Button asChild variant="outline" size="sm">
              <a href={stream} target="_blank" rel="noopener noreferrer">
                <MonitorPlay /> Watch
              </a>
            </Button>
          ) : undefined
        }
      >
        Match {m.number}
      </PageTitle>

      {board && m.status !== "final" ? (
        <BoardPanel board={board} leftLabel={view.slotName(m, "a").name} rightLabel={view.slotName(m, "b").name} format={fmt} />
      ) : (
        <Scoreline view={view} m={m} />
      )}

      <dl className="grid grid-cols-1 overflow-hidden rounded-xl border bg-card text-sm sm:grid-cols-2">
        <Row label="Court">
          {m.courtId ? (
            <Link prefetch={false} href={hrefs.court(view, m.courtId)} className="text-link underline-offset-2 hover:underline">
              {view.courtName(m.courtId)}
            </Link>
          ) : (
            "To be assigned"
          )}
        </Row>
        <Row label={m.status === "scheduled" ? "Expected start" : "Scheduled"}>{scheduled ?? "TBD"}</Row>
        <Row label="Started">{at(m.start) ?? <Muted>{m.status === "scheduled" ? "Not yet" : "Not recorded"}</Muted>}</Row>
        <Row label="Ended">{at(m.end) ? `${at(m.end)}${minutes !== null ? ` · ${minutes} min` : ""}` : <Muted>{m.status === "final" ? "Not recorded" : "Not yet"}</Muted>}</Row>
        <Row label="Result">
          {m.status === "final" ? (
            <>
              Final{at(m.fin) ? ` since ${at(m.fin)}` : ""}
              {m.changedAt && <span className="text-muted-foreground"> · corrected {at(m.changedAt)}</span>}
            </>
          ) : (
            <Muted>Not finalized yet</Muted>
          )}
          {m.review && <span className="text-muted-foreground"> · under review</span>}
        </Row>
        {work && (
          <Row label="Work team">
            {!work.placeholder && m.work ? (
              <TeamLink view={view} id={m.work}>
                {work.name}
              </TeamLink>
            ) : (
              <Muted>{work.name}</Muted>
            )}
          </Row>
        )}
        {fmt && <Row label="Format">{describeFormat(fmt)}</Row>}
        <Row label="Starting score">{fmt ? startLine(fmt) : "0-0"}</Row>
        {view.exitsOf(m.id).map((e) => (
          <Row key={`${e.result}-${e.stage.id}-${e.seed}`} label={e.result === "winner" ? "Winner goes to" : "Loser goes to"}>
            <Link prefetch={false} href={hrefs.stage(view, e.stage.id)} className="text-link underline-offset-2 hover:underline">
              {e.stage.name}
            </Link>
            {e.match && (
              <>
                {" · "}
                <Link prefetch={false} href={hrefs.match(view, e.match.id)} className="text-link underline-offset-2 hover:underline">
                  M{e.match.number}
                </Link>
              </>
            )}
          </Row>
        ))}
        <Row label="Part of">
          <Link prefetch={false} href={home.href} className="text-link underline-offset-2 hover:underline">
            {view.label(m)}
          </Link>
        </Row>
      </dl>
    </div>
  );
}

/** Both teams with sets won, and each set's points, large. */
function Scoreline({ view, m }: { view: View; m: SnapMatch }) {
  const win = winnerSide(m);
  const won = (s: "a" | "b") => m.sets.filter((x) => (s === "a" ? x.a > x.b : x.b > x.a)).length;
  const side = (s: "a" | "b") => {
    const { name, placeholder } = view.slotName(m, s);
    const id = s === "a" ? m.a : m.b;
    return (
      <div className={cn("flex items-center gap-3 px-4 py-3", win === s && "font-bold", win && win !== s && "text-muted-foreground")}>
        <span className="min-w-0 flex-1 truncate text-lg">
          {id ? (
            <TeamLink view={view} id={id}>
              {name}
            </TeamLink>
          ) : (
            <span className={cn(placeholder && "italic text-muted-foreground")}>{name}</span>
          )}
        </span>
        {m.sets.map((x, i) => (
          <span
            key={i}
            className={cn("w-8 text-center text-lg tabular-nums", (s === "a" ? x.a > x.b : x.b > x.a) ? "font-bold text-foreground" : "font-normal text-muted-foreground")}
          >
            {s === "a" ? x.a : x.b}
          </span>
        ))}
        {m.sets.length > 0 && <span className="w-10 text-right text-4xl font-black tabular-nums">{won(s)}</span>}
      </div>
    );
  };
  return (
    <section aria-label="Score" className="overflow-hidden rounded-xl border bg-card shadow-xs">
      {m.sets.length > 0 && (
        <div className="flex items-center gap-3 border-b bg-muted/60 px-4 py-1.5 text-xs font-semibold text-muted-foreground uppercase">
          <span className="flex-1">{m.status === "final" ? "Final" : "Score so far"}</span>
          {m.sets.map((_, i) => (
            <span key={i} className="w-8 text-center">
              S{i + 1}
            </span>
          ))}
          <span className="w-10 text-right">Sets</span>
        </div>
      )}
      <div className="divide-y">
        {side("a")}
        {side("b")}
      </div>
      {!m.sets.length && (
        <p className="border-t px-4 py-2 text-sm text-muted-foreground">{m.status === "live" ? "In progress." : "Not played yet."}</p>
      )}
    </section>
  );
}

/** "4-4 each set" / "4-4 (set 3 at 0-0)" / "0-0". */
function startLine(f: MatchFormat): string {
  if (!f.startAt) return "0-0";
  const decider = f.mode === "best_of" && f.sets >= 3 && !f.startDecider ? ` (set ${f.sets} at 0-0)` : f.sets > 1 ? " each set" : "";
  return `${f.startAt}-${f.startAt}${decider}`;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 border-b px-4 py-2.5 sm:odd:border-r">
      <dt className="w-28 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function Muted({ children }: { children: React.ReactNode }) {
  return <span className="text-muted-foreground">{children}</span>;
}
