"use client";

import Link from "next/link";
import { StandingsTable } from "@/components/StandingsTable";
import { useLive } from "./LiveProvider";
import { Empty, MatchCard, PageTitle, base } from "./bits";

export function PoolsView() {
  const { view, snap } = useLive();
  if (!snap.pools.length) return <Empty>Pools haven’t been posted yet.</Empty>;
  return (
    <div>
      <PageTitle sub="Tap a pool for every match">Pools</PageTitle>
      <div className="flex flex-col gap-4">
        {snap.pools.map((p) => {
          const st = view.stageById.get(p.stageId);
          return (
            <section key={p.id} className="rounded-lg border-2 border-navy/15 bg-white p-3" aria-labelledby={`p${p.id}`}>
              <div className="mb-1 flex items-baseline justify-between gap-2">
                <h2 id={`p${p.id}`} className="text-lg font-bold">
                  <Link prefetch={false} href={`${base(view)}/pools/${p.id}`} className="underline-offset-2 hover:underline">
                    {p.name} →
                  </Link>
                </h2>
                <span className="text-sm text-navy/70">
                  {p.completed}/{p.total} final
                </span>
              </div>
              <StandingsTable rows={p.standings} nameOf={(id) => view.teamName(id)} caption={`${p.name} standings`} showSplits={st?.format.mode === "fixed_sets"} />
            </section>
          );
        })}
      </div>
    </div>
  );
}

export function PoolView({ poolId }: { poolId: number }) {
  const { view } = useLive();
  const p = view.poolById.get(poolId);
  if (!p) return <Empty>Pool not found.</Empty>;
  const st = view.stageById.get(p.stageId);
  const ms = view.sorted(view.snap.matches.filter((m) => m.poolId === poolId));
  const courts = [...new Set(ms.map((m) => m.courtId).filter(Boolean))].map((c) => view.courtName(c));
  return (
    <div className="flex flex-col gap-5">
      <PageTitle sub={`${p.teamIds.length} teams · ${courts.join(", ") || "court TBD"} · ${p.completed}/${p.total} final`}>{p.name}</PageTitle>
      <section className="rounded-lg border-2 border-navy/15 bg-white p-3" aria-label="Standings">
        <StandingsTable rows={p.standings} nameOf={(id) => view.teamName(id)} caption={`${p.name} standings`} showSplits={st?.format.mode === "fixed_sets"} />
        {p.overridden && <p className="mt-2 text-xs text-navy/70">Finishing order set by the organizers.</p>}
      </section>
      <section aria-labelledby="pm" className="flex flex-col gap-2">
        <h2 id="pm" className="text-lg font-bold">
          Matches
        </h2>
        {ms.length ? ms.map((m) => <MatchCard key={m.id} view={view} m={m} showLabel={false} />) : <Empty>No matches scheduled yet.</Empty>}
      </section>
    </div>
  );
}
