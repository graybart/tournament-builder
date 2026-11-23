"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { BVMatch, BVRound, BVSide } from "@/lib/bracketView";
import { TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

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

  if (!rounds.length) return <p className="text-sm text-muted-foreground">No bracket matches.</p>;

  return (
    <div className="flex flex-col gap-3">
      <Tabs value={String(view)} onValueChange={(v) => setView(v === "all" ? "all" : Number(v))}>
        <TabsList aria-label={`${label} rounds`} className="h-10 justify-start">
          {rounds.map((r, i) => (
            <TabsTrigger key={r.name} value={String(i)} className="flex-none">
              {r.name}
            </TabsTrigger>
          ))}
          <TabsTrigger value="all" className="flex-none">
            All rounds
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {view === "all" ? (
        <div className="-mx-4 overflow-x-auto px-4 pb-2">
          <div className="flex min-h-full gap-4">
            {rounds.map((r) => (
              <section key={r.name} className="flex w-64 shrink-0 flex-col" aria-label={r.name}>
                <h3 className="mb-2 text-xs font-bold tracking-wider text-muted-foreground uppercase">{r.name}</h3>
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
    <div className={cn("flex items-center gap-2 px-3 py-2", highlight && "bg-gold-soft/60", s.winner && "font-bold")}>
      <span className="w-6 shrink-0 text-xs text-muted-foreground tabular-nums">{s.seed ?? ""}</span>
      <span className={cn("min-w-0 flex-1 truncate", big ? "text-base" : "text-sm", s.placeholder && "text-muted-foreground italic")}>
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
          <span key={i} className={(which === "a" ? x.a > x.b : x.b > x.a) ? "font-bold" : "text-muted-foreground"}>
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
  const body = (
    <div className={cn("overflow-hidden rounded-xl border-2 bg-card shadow-xs", m.needsReview ? "border-warning" : m.status === "live" ? "border-live" : "border-border")}>
      <div className="flex items-center justify-between gap-2 border-b bg-muted px-3 py-1 text-xs">
        <span className="font-bold">M{m.number}</span>
        <span className="truncate text-muted-foreground">
          {m.court} · {m.time}
        </span>
        <span className="flex gap-1">
          {m.status === "live" && <Badge variant="live">LIVE</Badge>}
          {m.status === "final" && <Badge variant="success">FINAL</Badge>}
          {m.updated && <Badge variant="warning">UPDATED</Badge>}
        </span>
      </div>
      <SideRow s={m.a} sets={m.sets} which="a" highlight={!!highlightTeamId && m.a.teamId === highlightTeamId} big={big} teamHref={teamHref(m.a)} />
      <div className="border-t" />
      <SideRow s={m.b} sets={m.sets} which="b" highlight={!!highlightTeamId && m.b.teamId === highlightTeamId} big={big} teamHref={teamHref(m.b)} />
      {m.needsReview && (
        <p className="flex items-center gap-1.5 bg-warning/15 px-3 py-1 text-xs font-semibold">
          <TriangleAlert className="size-3.5" /> Needs review: {m.reviewReason}
        </p>
      )}
    </div>
  );
  return href ? (
    <Link prefetch={false} href={href} className="block rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" aria-label={`Match ${m.number}: ${m.a.name} vs ${m.b.name}`}>
      {body}
    </Link>
  ) : (
    body
  );
}
