"use client";

import { useState } from "react";
import Link from "next/link";
import { Info, Maximize2, MonitorPlay } from "lucide-react";
import type { View } from "@/lib/publicView";
import { BOX_H, BOX_W, FOOT, GAP_X, HEAD, ROW, layoutBracket, type Placed } from "@/lib/bracketLayout";
import type { SnapMatch } from "@/lib/snapshot";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useLive } from "./LiveProvider";
import { CollapseAll, CollapseGroup, Empty, MatchCard, MatchMenu, PageTitle, Panel, TeamLink, hrefs, shortCourt, winnerSide } from "./bits";
import { BackLink, ScheduleSwitcher } from "./PoolsView";
import { StandingsMini } from "./StandingsMini";

const STATUS_TEXT = {
  projected: "Teams fill in as earlier matches finish.",
  set: "Seeded. Play hasn’t started.",
  underway: "In progress.",
  done: "Complete.",
} as const;

/** A bracket (tree) or Swiss stage. */
export function BracketStageView({ stageId }: { stageId: number }) {
  const { view, snap } = useLive();
  const s = view.stageById.get(stageId);
  if (!s || s.type === "pool") return <Empty>Bracket not found.</Empty>;
  const div = view.division(s.divisionId);

  const header = (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {div && <BackLink href={hrefs.division(view, div.id)}>{view.multi ? div.name : "Schedule"}</BackLink>}
        <span className="flex-1" />
        <ScheduleSwitcher view={view} divisionId={s.divisionId} current={`stage:${s.id}`} />
      </div>
      <PageTitle sub={`${s.type === "swiss" ? `${snap.swiss[s.id]?.length ?? 0} teams · ${s.rounds} rounds` : `${snap.seeds[s.id]?.length ?? 0} teams`} · ${view.formatText(s.id)}`}>
        {view.multi && div ? <span className="text-muted-foreground">{view.divisionCode(div.id)} · </span> : null}
        {s.name}
      </PageTitle>
    </>
  );

  if (s.type === "swiss") {
    const ms = snap.matches.filter((m) => m.stageId === stageId);
    const rows = snap.swiss[stageId] ?? [];
    const rounds = [...new Set(ms.map((m) => m.round))].sort((a, b) => b - a);
    return (
      <CollapseGroup>
      <div className="flex flex-col gap-4">
        {header}
        <CollapseAll className="-mt-2 self-end" />
        <Panel title="Standings" id="swiss-standings">
          <StandingsMini view={view} rows={rows} caption={`${s.name} standings`} showSplits={s.format.mode === "fixed_sets"} />
        </Panel>
        {rounds.map((r) => (
          <Panel key={r} title={`Round ${r}`} id={`round-${r}`}>
            <ol className="flex flex-col gap-2">
              {view.sorted(ms.filter((m) => m.round === r)).map((m) => (
                <li key={m.id}>
                  <MatchCard view={view} m={m} showLabel={false} />
                </li>
              ))}
            </ol>
            {s.byes[r - 1] ? <p className="mt-2 text-sm text-muted-foreground italic">Bye: {view.teamName(s.byes[r - 1]!)}</p> : null}
          </Panel>
        ))}
        {!rounds.length && <Empty>Round 1 is posted when pool play ends.</Empty>}
      </div>
      </CollapseGroup>
    );
  }

  const status = view.bracketStatus(stageId);
  const exits = view.stageExits(stageId);
  return (
    <div className="flex flex-col gap-3">
      {header}
      <Alert>
        <Info />
        <AlertDescription className="text-foreground">
          {STATUS_TEXT[status]}
          {exits.length > 0 && (
            <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
              {exits.map((e) => (
                <span key={`${e.result}-${e.stage.id}`}>
                  {e.count} {e.result === "winner" ? (e.count === 1 ? "winner" : "winners") : e.count === 1 ? "loser" : "losers"} go to{" "}
                  <Link prefetch={false} href={hrefs.stage(view, e.stage.id)} className="font-semibold text-link underline-offset-2 hover:underline">
                    {e.stage.name}
                  </Link>
                </span>
              ))}
            </span>
          )}
        </AlertDescription>
      </Alert>
      <BracketTree view={view} stageId={stageId} />
    </div>
  );
}

function BracketTree({ view, stageId }: { view: View; stageId: number }) {
  const ms = view.snap.matches.filter((m) => m.stageId === stageId);
  const [setScores, setSetScores] = useState(false);
  const [full, setFull] = useState(false);
  if (!ms.length) return <Empty>No bracket matches yet.</Empty>;
  const L = layoutBracket(ms);
  const pos = new Map(L.placed.map((p) => [p.m.id, p]));
  // Matches whose teams leave this bracket (no next match here) get a box saying where they go.
  const hasNext = new Set(L.edges.map((e) => e.from));
  const exiting = L.placed.filter((p) => !hasNext.has(p.m.id) && view.exitsOf(p.m.id).length > 0);
  const exitX = exiting.length ? Math.max(...exiting.map((p) => p.x)) + BOX_W + GAP_X : 0;
  const width = exiting.length ? Math.max(L.width, exitX + EXIT_W) : L.width;
  const sideY = (p: Placed, side: "a" | "b") => p.y + 2 + HEAD + ROW * (side === "a" ? 0.5 : 1.5) + (side === "b" ? 1 : 0);
  const name = view.stageById.get(stageId)?.name ?? "Bracket";

  const controls = (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex items-center gap-2">
        <Switch id={`set-scores-${full ? "f" : "p"}`} checked={setScores} onCheckedChange={setSetScores} />
        <Label htmlFor={`set-scores-${full ? "f" : "p"}`}>Show set scores</Label>
      </div>
      {!full && (
        <Button variant="outline" size="sm" onClick={() => setFull(true)}>
          <Maximize2 /> Full screen
        </Button>
      )}
    </div>
  );

  const tree = (
    <div className="overflow-x-auto overscroll-x-contain rounded-xl border bg-card p-3 shadow-xs">
      <div className="relative" style={{ width, height: L.height }}>
        {L.rounds.map((r) => {
          const first = view.firstStart(ms.filter((m) => m.round === r && m !== L.third));
          const sample = ms.find((m) => m.round === r && m !== L.third)!;
          return (
            <div key={r} className="absolute top-0 text-xs font-bold tracking-wide text-muted-foreground uppercase" style={{ left: L.x(r), width: BOX_W }}>
              {view.roundLabel(sample)}
              {first && <span className="ml-1 font-normal normal-case">· {view.when(first)}</span>}
            </div>
          );
        })}
        <svg className="pointer-events-none absolute inset-0" width={width} height={L.height} aria-hidden>
          {exiting.map((p) => (
            <path
              key={`exit-${p.m.id}`}
              d={`M${p.x + BOX_W} ${p.y + BOX_H / 2}H${exitX}`}
              fill="none"
              stroke={p.m.status === "final" ? "var(--primary)" : "var(--input)"}
              strokeWidth={p.m.status === "final" ? 2 : 1.5}
            />
          ))}
          {L.edges.map((e) => {
            const a = pos.get(e.from)!;
            const b = pos.get(e.to)!;
            const x1 = a.x + BOX_W;
            const y1 = a.y + BOX_H / 2;
            const x2 = b.x;
            const y2 = sideY(b, e.side);
            const mx = x1 + GAP_X / 2;
            const done = a.m.status === "final";
            return (
              <path
                key={`${e.from}-${e.to}`}
                d={`M${x1} ${y1}H${mx}V${y2}H${x2}`}
                fill="none"
                stroke={done ? "var(--primary)" : "var(--input)"}
                strokeWidth={done ? 2 : 1.5}
              />
            );
          })}
        </svg>
        {L.third && pos.get(L.third.id) && (
          <div className="absolute text-xs font-bold tracking-wide text-muted-foreground uppercase" style={{ left: pos.get(L.third.id)!.x, top: pos.get(L.third.id)!.y - 20 }}>
            3rd place
          </div>
        )}
        {L.placed.map((p) => (
          <div key={p.m.id} className="absolute" style={{ left: p.x, top: p.y, width: BOX_W, height: BOX_H }}>
            <BracketBox view={view} m={p.m} setScores={setScores} exitNote={hasNext.has(p.m.id)} />
          </div>
        ))}
        {exiting.map((p) => (
          <div key={`exitbox-${p.m.id}`} className="absolute" style={{ left: exitX, top: p.y + (BOX_H - EXIT_H) / 2, width: EXIT_W, height: EXIT_H }}>
            <ExitBox view={view} m={p.m} />
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-2">
      {controls}
      {!full && tree}
      <p className="text-xs text-muted-foreground">Scroll sideways to see later rounds.</p>
      <Dialog open={full} onOpenChange={setFull}>
        <DialogContent className="flex h-dvh max-h-dvh w-screen max-w-none flex-col gap-3 rounded-none border-0 p-3 sm:max-w-none">
          <div className="flex items-center gap-3 pr-10">
            <DialogTitle className="flex-1 truncate">{name}</DialogTitle>
            <DialogDescription className="sr-only">Full-screen bracket</DialogDescription>
            {controls}
          </div>
          <div className="min-h-0 flex-1 overflow-auto">{full && tree}</div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const EXIT_W = 176;
const EXIT_H = 64;

/** Where a match's winner and loser go in other brackets, e.g. "Winner → Silver · M41". */
function ExitBox({ view, m }: { view: View; m: SnapMatch }) {
  const w = winnerSide(m);
  return (
    <div className="flex h-full flex-col justify-center gap-1 rounded-lg border-2 border-dashed bg-card px-2.5 text-xs shadow-xs">
      {view.exitsOf(m.id).map((e) => {
        const team = w ? view.slotName(m, e.result === "winner" ? w : w === "a" ? "b" : "a").name : null;
        return (
          <div key={`${e.result}-${e.stage.id}-${e.seed}`} className="flex min-w-0 items-baseline gap-1">
            <span className="shrink-0 font-semibold text-muted-foreground">{e.result === "winner" ? "Winner" : "Loser"} →</span>
            <Link prefetch={false} href={hrefs.stage(view, e.stage.id)} className="truncate font-bold text-link underline-offset-2 hover:underline" title={team ?? undefined}>
              {e.stage.name}
            </Link>
            {e.match && (
              <Link prefetch={false} href={hrefs.match(view, e.match.id)} className="shrink-0 text-muted-foreground underline-offset-2 hover:underline">
                M{e.match.number}
              </Link>
            )}
          </div>
        );
      })}
    </div>
  );
}

function BracketBox({ view, m, setScores, exitNote }: { view: View; m: SnapMatch; setScores: boolean; exitNote?: boolean }) {
  // A match that continues here but also sends a team elsewhere (e.g. losers to a consolation bracket).
  const away = exitNote ? view.exitsOf(m.id) : [];
  const w = winnerSide(m);
  const stream = view.streamOf(m);
  const seedOf = (id: number | null) => (id ? (view.snap.seeds[m.stageId]?.find((s) => s.teamId === id)?.seed ?? null) : null);
  const row = (side: "a" | "b") => {
    const id = side === "a" ? m.a : m.b;
    const { name, placeholder } = view.slotName(m, side);
    const won = m.sets.filter((x) => (side === "a" ? x.a > x.b : x.b > x.a)).length;
    const seed = seedOf(id);
    return (
      <div className={cn("flex items-center gap-1.5 px-2", w === side && "bg-gold-soft/70 font-bold")} style={{ height: ROW }}>
        <span className="w-5 shrink-0 text-right text-[11px] text-muted-foreground tabular-nums">{seed ?? ""}</span>
        <span className={cn("min-w-0 flex-1 truncate text-sm", placeholder && "text-muted-foreground italic")}>
          {id ? (
            <TeamLink view={view} id={id}>
              {name}
            </TeamLink>
          ) : (
            name
          )}
        </span>
        {m.sets.length > 0 &&
          (setScores ? (
            <span className="flex gap-1.5 text-xs tabular-nums">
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
          ) : (
            <span className="w-4 text-right text-sm tabular-nums">{won}</span>
          ))}
      </div>
    );
  };
  return (
    <article
      className={cn("flex h-full flex-col overflow-visible rounded-lg border-2 bg-card shadow-xs", m.review ? "border-warning" : m.status === "live" ? "border-live" : "border-border")}
      aria-label={`Match ${m.number}`}
    >
      <div className="flex items-center gap-1 rounded-t-md bg-muted px-2 text-[11px]" style={{ height: HEAD }}>
        <span className="font-bold">M{m.number}</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {m.status === "live" ? "Now" : view.when(view.startOf(m))}
          {m.courtId ? ` @ ${shortCourt(view.courtName(m.courtId))}` : ""}
        </span>
        {m.status === "live" && (
          <Badge variant="live" className="px-1 py-0 text-[10px]">
            LIVE
          </Badge>
        )}
        {stream && <MonitorPlay className="size-3.5 text-link" />}
        <MatchMenu view={view} m={m} className="size-6" />
      </div>
      {row("a")}
      <div className="border-t" />
      {row("b")}
      <div className="truncate border-t px-2 text-[11px] leading-[20px] text-muted-foreground" style={{ height: FOOT }}>
        {away.length
          ? away.map((e) => `${e.result === "winner" ? "Winner" : "Loser"} → ${e.stage.name}`).join(" · ")
          : view.workName(m)
            ? `Work: ${view.workName(m)!.name}`
            : m.review
              ? "Under review"
              : "\u00a0"}
      </div>
    </article>
  );
}
