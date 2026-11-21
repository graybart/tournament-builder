"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { isThirdPlace, type View } from "@/lib/publicView";
import type { SnapMatch } from "@/lib/snapshot";
import { useLive } from "./LiveProvider";
import { Empty, MatchCard, MatchMenu, Panel, hrefs, shortCourt, winnerSide } from "./bits";
import { CloseIcon, ExpandIcon, TvIcon } from "./icons";
import { PrevNext } from "./PoolsView";
import { StandingsMini } from "./StandingsMini";

const STATUS_TEXT = {
  projected: "Projected from current standings — teams can change until pool play is final.",
  set: "Seeds are set. Play hasn’t started.",
  underway: "In progress.",
  done: "Complete.",
} as const;

/** A bracket (tree) or Swiss stage. */
export function BracketStageView({ stageId }: { stageId: number }) {
  const { view, snap } = useLive();
  const s = view.stageById.get(stageId);
  if (!s || s.type === "pool") return <Empty>Bracket not found.</Empty>;
  const siblings = view.stagesOfDivision(s.divisionId).filter((x) => x.type !== "pool");
  const i = siblings.findIndex((x) => x.id === s.id);
  const prev = siblings[i - 1];
  const next = siblings[i + 1];
  const div = view.division(s.divisionId);

  const header = (
    <>
      <div className="flex items-center gap-2">
        {div && (
          <Link prefetch={false} href={hrefs.division(view, div.id)} className="text-sm font-semibold text-darkgold underline">
            {view.multi ? div.name : "Schedule"}
          </Link>
        )}
        <span className="flex-1" />
        <PrevNext view={view} prev={prev ? { id: prev.id, name: prev.name } : null} next={next ? { id: next.id, name: next.name } : null} kind="stage" />
      </div>
      <div>
        <h1 className="text-2xl font-bold leading-tight">
          {view.multi && div ? <span className="text-navy/60">{view.divisionCode(div.id)} · </span> : null}
          {s.name}
        </h1>
        <p className="text-sm text-navy/70">
          {s.type === "swiss" ? `${snap.swiss[s.id]?.length ?? 0} teams · ${s.rounds} rounds` : `${snap.seeds[s.id]?.length ?? 0} teams`} · {view.formatText(s.id)}
        </p>
      </div>
    </>
  );

  if (s.type === "swiss") {
    const ms = snap.matches.filter((m) => m.stageId === stageId);
    const rows = snap.swiss[stageId] ?? [];
    const rounds = [...new Set(ms.map((m) => m.round))].sort((a, b) => b - a);
    return (
      <div className="flex flex-col gap-4">
        {header}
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
            {s.byes[r - 1] ? <p className="mt-2 text-sm italic text-navy/70">Bye: {view.teamName(s.byes[r - 1]!)}</p> : null}
          </Panel>
        ))}
        {!rounds.length && <Empty>Round 1 will be posted when pool play is final.</Empty>}
      </div>
    );
  }

  const status = view.bracketStatus(stageId);
  return (
    <div className="flex flex-col gap-3">
      {header}
      <p className={"rounded-lg px-3 py-2 text-sm " + (status === "projected" ? "bg-buzz/20 font-medium" : "bg-white")}>
        {status === "projected" ? (
          <>
            <strong>Projected</strong> from current standings — teams can change until pool play is final.
          </>
        ) : (
          STATUS_TEXT[status]
        )}
      </p>
      <BracketTree view={view} stageId={stageId} />
    </div>
  );
}

const BOX_W = 236;
const HEAD = 24;
const ROW = 30;
const FOOT = 22;
const BOX_H = HEAD + ROW * 2 + FOOT + 7; // + borders and divider
const GAP_Y = 18;
const GAP_X = 44;
const TOP = 34; // room for round headers

interface Placed {
  m: SnapMatch;
  x: number;
  y: number;
}

/** Lay out a single-elimination bracket left to right, each match centered on its feeders. */
export function layoutBracket(matches: SnapMatch[]) {
  const total = Math.max(0, ...matches.map((m) => m.round));
  const third = matches.find((m) => isThirdPlace(m, total)) ?? null;
  const main = matches.filter((m) => m !== third);
  const byId = new Map(main.map((m) => [m.id, m]));
  const final = main.find((m) => m.round === total) ?? null;
  const placed = new Map<number, Placed>();
  const edges: { from: number; to: number; side: "a" | "b" }[] = [];
  let slot = 0;
  const minRound = Math.min(...main.map((m) => m.round));
  const x = (round: number) => (round - minRound) * (BOX_W + GAP_X);

  // Returns the center y of the subtree rooted at `m`.
  const place = (m: SnapMatch): number => {
    const centers: number[] = [];
    for (const side of ["a", "b"] as const) {
      const src = side === "a" ? m.aSrc : m.bSrc;
      const child = src?.kind === "winner" ? byId.get(src.matchId) : undefined;
      if (child) {
        centers.push(place(child));
        edges.push({ from: child.id, to: m.id, side });
      } else if (m.round > minRound) {
        centers.push(slot++ * (BOX_H + GAP_Y) + BOX_H / 2); // a bye: keep the spacing a match would take
      }
    }
    const center = centers.length ? centers.reduce((a, b) => a + b, 0) / centers.length : slot++ * (BOX_H + GAP_Y) + BOX_H / 2;
    placed.set(m.id, { m, x: x(m.round), y: TOP + center - BOX_H / 2 });
    return center;
  };
  if (final) place(final);
  // Anything not reachable from the final (unusual) goes underneath.
  for (const m of main.sort((a, b) => a.round - b.round || (a.pos ?? 0) - (b.pos ?? 0))) {
    if (!placed.has(m.id)) placed.set(m.id, { m, x: x(m.round), y: TOP + slot++ * (BOX_H + GAP_Y) });
  }
  let height = Math.max(TOP + BOX_H, ...[...placed.values()].map((p) => p.y + BOX_H));
  if (third) {
    const f = final ? placed.get(final.id) : undefined;
    const y = Math.max(height + 36, (f?.y ?? 0) + BOX_H + 70);
    placed.set(third.id, { m: third, x: x(third.round), y });
    height = y + BOX_H;
  }
  const rounds = [...new Set(main.map((m) => m.round))].sort((a, b) => a - b);
  const width = (rounds.length ? x(rounds.at(-1)!) : 0) + BOX_W;
  return { placed: [...placed.values()], edges, width, height: height + 8, rounds, total, third, x };
}

function BracketTree({ view, stageId }: { view: View; stageId: number }) {
  const ms = view.snap.matches.filter((m) => m.stageId === stageId);
  const [setScores, setSetScores] = useState(false);
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [full]);
  if (!ms.length) return <Empty>No bracket matches yet.</Empty>;
  const L = layoutBracket(ms);
  const pos = new Map(L.placed.map((p) => [p.m.id, p]));
  const sideY = (p: Placed, side: "a" | "b") => p.y + 2 + HEAD + ROW * (side === "a" ? 0.5 : 1.5) + (side === "b" ? 1 : 0);

  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex min-h-10 items-center gap-2 rounded-full border border-navy/20 bg-white px-3 text-sm font-semibold">
        <input type="checkbox" checked={setScores} onChange={(e) => setSetScores(e.target.checked)} className="size-4" />
        Set scores
      </label>
      <button
        type="button"
        onClick={() => setFull((f) => !f)}
        className="flex min-h-10 items-center gap-1.5 rounded-full border border-navy/20 bg-white px-3 text-sm font-semibold"
      >
        {full ? <CloseIcon className="size-4" /> : <ExpandIcon className="size-4" />}
        {full ? "Close full screen" : "Open in full screen"}
      </button>
    </div>
  );

  const tree = (
    <div className="overflow-x-auto overscroll-x-contain rounded-xl border border-navy/12 bg-white p-3 shadow-sm">
      <div className="relative" style={{ width: L.width, height: L.height }}>
        {L.rounds.map((r) => {
          const first = view.firstStart(ms.filter((m) => m.round === r && m !== L.third));
          const sample = ms.find((m) => m.round === r && m !== L.third)!;
          return (
            <div key={r} className="absolute top-0 text-xs font-bold uppercase tracking-wide text-navy/65" style={{ left: L.x(r), width: BOX_W }}>
              {view.roundLabel(sample)}
              {first && <span className="ml-1 font-normal normal-case text-navy/55">· {view.when(first)}</span>}
            </div>
          );
        })}
        <svg className="pointer-events-none absolute inset-0" width={L.width} height={L.height} aria-hidden>
          {L.edges.map((e) => {
            const a = pos.get(e.from)!;
            const b = pos.get(e.to)!;
            const x1 = a.x + BOX_W;
            const y1 = a.y + BOX_H / 2;
            const x2 = b.x;
            const y2 = sideY(b, e.side);
            const mx = x1 + GAP_X / 2;
            const done = a.m.status === "final";
            return <path key={`${e.from}-${e.to}`} d={`M${x1} ${y1}H${mx}V${y2}H${x2}`} fill="none" stroke={done ? "#003d69" : "#05203966"} strokeWidth={done ? 2 : 1.5} />;
          })}
        </svg>
        {L.third && pos.get(L.third.id) && (
          <div className="absolute text-xs font-bold uppercase tracking-wide text-navy/65" style={{ left: pos.get(L.third.id)!.x, top: pos.get(L.third.id)!.y - 20 }}>
            3rd place
          </div>
        )}
        {L.placed.map((p) => (
          <div key={p.m.id} className="absolute" style={{ left: p.x, top: p.y, width: BOX_W, height: BOX_H }}>
            <BracketBox view={view} m={p.m} setScores={setScores} />
          </div>
        ))}
      </div>
    </div>
  );

  if (full) {
    return (
      <div role="dialog" aria-modal aria-label="Bracket" className="fixed inset-0 z-[60] flex flex-col gap-3 overflow-auto bg-diploma p-3">
        <div className="flex items-center gap-2">
          <h2 className="flex-1 truncate text-lg font-bold">{view.stageById.get(stageId)?.name}</h2>
          {controls}
        </div>
        {tree}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {controls}
      {tree}
      <p className="text-xs text-navy/60">Scroll sideways to see later rounds.</p>
    </div>
  );
}

function BracketBox({ view, m, setScores }: { view: View; m: SnapMatch; setScores: boolean }) {
  const w = winnerSide(view, m);
  const stream = view.streamOf(m);
  const seedOf = (id: number | null) => (id ? (view.snap.seeds[m.stageId]?.find((s) => s.teamId === id)?.seed ?? null) : null);
  const row = (side: "a" | "b") => {
    const id = side === "a" ? m.a : m.b;
    const { name, placeholder } = view.slotName(m, side);
    const won = m.sets.filter((x) => (side === "a" ? x.a > x.b : x.b > x.a)).length;
    const seed = seedOf(id);
    return (
      <div className={"flex items-center gap-1.5 px-2 " + (w === side ? "bg-lightgold/35 font-bold" : "")} style={{ height: ROW }}>
        <span className="w-5 shrink-0 text-right text-[11px] tabular-nums text-navy/50">{seed ?? ""}</span>
        <span className={"min-w-0 flex-1 truncate text-sm " + (placeholder ? "italic text-navy/55" : "")}>
          {id ? (
            <Link prefetch={false} href={hrefs.team(view, id)} className="underline-offset-2 hover:underline">
              {name}
            </Link>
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
                  <span key={i} className={v > o ? "font-bold" : "text-navy/50"}>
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
  const border = m.review ? "border-buzz" : m.status === "live" ? "border-azalea" : "border-navy/20";
  return (
    <article className={"flex h-full flex-col overflow-visible rounded-md border-2 bg-white " + border} aria-label={`Match ${m.number}`}>
      <div className="flex items-center gap-1 rounded-t bg-navy/[0.05] px-2 text-[11px]" style={{ height: HEAD }}>
        <span className="font-bold">M{m.number}</span>
        <span className="min-w-0 flex-1 truncate text-navy/70">
          {m.status === "live" ? "Now" : view.when(view.startOf(m))}
          {m.courtId ? ` @ ${shortCourt(view.courtName(m.courtId))}` : ""}
        </span>
        {m.status === "live" && <span className="rounded bg-azalea px-1 font-bold text-white">LIVE</span>}
        {stream && <TvIcon className="size-3.5 text-bright-blue" />}
        <MatchMenu view={view} m={m} />
      </div>
      {row("a")}
      <div className="border-t border-navy/10" />
      {row("b")}
      <div className="truncate border-t border-navy/10 px-2 text-[11px] leading-[20px] text-navy/60" style={{ height: FOOT }}>
        {m.work ? `Work: ${view.teamName(m.work)}` : m.review ? "Under review" : " "}
      </div>
    </article>
  );
}
