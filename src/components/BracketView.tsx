"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { BVMatch, BVRound, BVSide } from "@/lib/bracketView";

/**
 * Single-elimination bracket. Phones get round tabs (one round at a time, big text);
 * wider screens get every round side by side, scrolling horizontally if needed.
 */
export function BracketView({
  rounds,
  hrefBase,
  teamHrefBase,
  highlightTeamId,
  label,
}: {
  /** When set (and matches aren't links), team names link to `${teamHrefBase}/${teamId}`. */
  teamHrefBase?: string;
  rounds: BVRound[];
  /** Each match links to `${hrefBase}/${matchId}` when set. */
  hrefBase?: string;
  highlightTeamId?: number;
  label: string;
}) {
  // Start on the first round that still has unfinished matches.
  const firstOpen = Math.max(0, rounds.findIndex((r) => r.matches.some((m) => m.status !== "final")));
  const [view, setView] = useState<number | "all">(firstOpen);
  useEffect(() => {
    if (window.matchMedia("(min-width: 768px)").matches) setView("all");
  }, []);

  if (!rounds.length) return <p className="hint">No bracket matches.</p>;

  return (
    <div className="flex flex-col gap-3">
      <div role="tablist" aria-label={`${label} rounds`} className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {rounds.map((r, i) => (
          <button
            key={r.name}
            role="tab"
            aria-selected={view === i}
            onClick={() => setView(i)}
            className={"btn btn-sm shrink-0 " + (view === i ? "bg-navy text-white" : "border-2 border-navy/30 bg-white")}
          >
            {r.name}
          </button>
        ))}
        <button
          role="tab"
          aria-selected={view === "all"}
          onClick={() => setView("all")}
          className={"btn btn-sm shrink-0 " + (view === "all" ? "bg-navy text-white" : "border-2 border-navy/30 bg-white")}
        >
          All rounds
        </button>
      </div>

      {view === "all" ? (
        <div className="-mx-4 overflow-x-auto px-4 pb-2">
          <div className="flex min-h-full gap-4">
            {rounds.map((r) => (
              <section key={r.name} className="flex w-64 shrink-0 flex-col" aria-label={r.name}>
                <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-navy/70">{r.name}</h3>
                <div className="flex flex-1 flex-col justify-around gap-3">
                  {r.matches.map((m) => (
                    <MatchBox key={m.id} m={m} href={hrefBase ? `${hrefBase}/${m.id}` : undefined} teamHrefBase={teamHrefBase} highlightTeamId={highlightTeamId} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      ) : (
        <section aria-label={rounds[view]!.name} className="flex flex-col gap-3">
          {rounds[view]!.matches.map((m) => (
            <MatchBox key={m.id} m={m} href={hrefBase ? `${hrefBase}/${m.id}` : undefined} teamHrefBase={teamHrefBase} highlightTeamId={highlightTeamId} big />
          ))}
        </section>
      )}
    </div>
  );
}

function SideRow({
  s,
  sets,
  which,
  highlight,
  big,
  teamHref,
}: {
  s: BVSide;
  sets: BVMatch["sets"];
  which: "a" | "b";
  highlight: boolean;
  big?: boolean;
  teamHref?: string;
}) {
  return (
    <div className={"flex items-center gap-2 px-3 py-2 " + (highlight ? "bg-lightgold/40 " : "") + (s.winner ? "font-bold" : "")}>
      <span className="w-6 shrink-0 text-xs tabular-nums text-navy/60">{s.seed ?? ""}</span>
      <span className={"min-w-0 flex-1 truncate " + (big ? "text-base " : "text-sm ") + (s.placeholder ? "italic text-navy/60" : "")}>
        {teamHref ? (
          <Link prefetch={false} href={teamHref} className="underline-offset-2 hover:underline">
            {s.name}
          </Link>
        ) : (
          s.name
        )}
        {s.winner && <span className="sr-only"> (winner)</span>}
      </span>
      <span className="flex gap-2 text-sm tabular-nums">
        {sets.map((x, i) => (
          <span key={i} className={(which === "a" ? x.a > x.b : x.b > x.a) ? "font-bold" : "text-navy/60"}>
            {which === "a" ? x.a : x.b}
          </span>
        ))}
      </span>
    </div>
  );
}

function MatchBox({
  m,
  href,
  teamHrefBase,
  highlightTeamId,
  big,
}: {
  m: BVMatch;
  href?: string;
  teamHrefBase?: string;
  highlightTeamId?: number;
  big?: boolean;
}) {
  const teamHref = (side: BVSide) => (!href && teamHrefBase && side.teamId ? `${teamHrefBase}/${side.teamId}` : undefined);
  const border = m.needsReview ? "border-buzz" : m.status === "live" ? "border-azalea" : "border-navy/15";
  const body = (
    <div className={"overflow-hidden rounded-md border-2 bg-white shadow-sm " + border}>
      <div className="flex items-center justify-between gap-2 bg-diploma px-3 py-1 text-xs">
        <span className="font-bold">M{m.number}</span>
        <span className="truncate text-navy/70">
          {m.court} · {m.time}
        </span>
        <span className="flex gap-1">
          {m.status === "live" && <span className="rounded bg-azalea px-1.5 font-bold uppercase text-white">Live</span>}
          {m.status === "final" && <span className="rounded bg-lawn px-1.5 font-bold uppercase text-white">Final</span>}
          {m.updated && <span className="rounded bg-buzz px-1.5 font-bold uppercase text-navy">Updated</span>}
        </span>
      </div>
      <SideRow s={m.a} sets={m.sets} which="a" highlight={!!highlightTeamId && m.a.teamId === highlightTeamId} big={big} teamHref={teamHref(m.a)} />
      <div className="border-t border-navy/10" />
      <SideRow s={m.b} sets={m.sets} which="b" highlight={!!highlightTeamId && m.b.teamId === highlightTeamId} big={big} teamHref={teamHref(m.b)} />
      {m.needsReview && <p className="bg-buzz/20 px-3 py-1 text-xs font-semibold">⚠ Needs review: {m.reviewReason}</p>}
    </div>
  );
  return href ? (
    <Link prefetch={false} href={href} className="block rounded-md focus-visible:outline-3" aria-label={`Match ${m.number}: ${m.a.name} vs ${m.b.name}`}>
      {body}
    </Link>
  ) : (
    body
  );
}
