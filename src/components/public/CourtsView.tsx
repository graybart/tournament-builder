"use client";

import Link from "next/link";
import { useState } from "react";
import type { SnapMatch } from "@/lib/snapshot";
import type { View } from "@/lib/publicView";
import { useLive } from "./LiveProvider";
import { Empty, MatchCard, PageTitle, StatusPills, base, timeText } from "./bits";

function Compact({ view, m }: { view: View; m: SnapMatch }) {
  const a = view.slotName(m, "a");
  const bb = view.slotName(m, "b");
  return (
    <div className={"rounded-md border-2 bg-white px-2.5 py-2 text-sm " + (m.status === "live" ? "border-azalea" : "border-navy/15")}>
      <div className="flex items-center gap-2">
        <span className="font-bold">M{m.number}</span>
        <span className="font-semibold">{m.status === "live" ? "Now" : timeText(view, m)}</span>
        <span className="ml-auto">
          <StatusPills view={view} m={m} />
        </span>
      </div>
      <div className="truncate text-navy/70">{view.label(m)}</div>
      <div className={"truncate " + (a.placeholder ? "italic text-navy/60" : "font-medium")}>{a.name}</div>
      <div className={"truncate " + (bb.placeholder ? "italic text-navy/60" : "font-medium")}>{bb.name}</div>
      {m.sets.length > 0 && <div className="tabular-nums text-navy/80">{view.setsFor(m, null)}</div>}
    </div>
  );
}

export function CourtsView() {
  const { view, snap } = useLive();
  const [filter, setFilter] = useState<number | "all">("all");
  if (!snap.courts.length) return <Empty>No courts yet.</Empty>;
  const b = base(view);
  const stagesWithMatches = snap.stages.filter((s) => snap.matches.some((m) => m.stageId === s.id));

  return (
    <div className="flex flex-col gap-6">
      <PageTitle sub="What’s on each court now and next">Courts</PageTitle>

      <section aria-labelledby="nn" className="flex flex-col gap-2">
        <h2 id="nn" className="sr-only">
          Now and next
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {snap.courts.map((c) => {
            const { now, next, remaining } = view.nowAndNext(c.id);
            return (
              <Link key={c.id} href={`${b}/courts/${c.id}`} className="flex flex-col gap-1.5 rounded-lg border-2 border-navy/15 bg-white p-3 hover:border-navy">
                <span className="flex items-baseline justify-between">
                  <span className="text-lg font-bold">{c.name}</span>
                  <span className="text-xs text-navy/70">{remaining ? `${remaining} left` : "Done"}</span>
                </span>
                {now ? (
                  <span className="text-sm">
                    <span className={"mr-1 rounded px-1.5 text-xs font-bold uppercase " + (now.status === "live" ? "bg-azalea text-white" : "bg-navy/10")}>
                      {now.status === "live" ? "Now" : "Up"}
                    </span>
                    <strong>M{now.number}</strong> {view.slotName(now, "a").name} vs {view.slotName(now, "b").name}
                    {now.status === "live" && now.sets.length ? <span className="tabular-nums"> · {view.setsFor(now, null)}</span> : ` · ${timeText(view, now)}`}
                  </span>
                ) : (
                  <span className="text-sm text-navy/70">No more matches.</span>
                )}
                {next && (
                  <span className="text-sm text-navy/80">
                    <span className="mr-1 rounded bg-navy/10 px-1.5 text-xs font-bold uppercase">Next</span>
                    M{next.number} {view.slotName(next, "a").name} vs {view.slotName(next, "b").name} · {timeText(view, next)}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="grid-h" className="flex flex-col gap-3">
        <h2 id="grid-h" className="text-lg font-bold">
          All courts
        </h2>
        <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
          {[{ id: "all" as const, name: "Everything" }, ...stagesWithMatches.map((s) => ({ id: s.id, name: s.name }))].map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={"btn btn-sm " + (filter === f.id ? "bg-navy text-white" : "border-2 border-navy/30 bg-white")}
            >
              {f.name}
            </button>
          ))}
        </div>
        <div className="-mx-4 overflow-x-auto px-4 pb-2">
          <div className="flex gap-3">
            {snap.courts.map((c) => {
              const q = view.courtQueue(c.id).filter((m) => filter === "all" || m.stageId === filter);
              return (
                <section key={c.id} aria-label={c.name} className="flex w-56 shrink-0 flex-col gap-2">
                  <h3 className="rounded-md bg-navy px-3 py-1.5 font-semibold text-white">
                    <Link prefetch={false} href={`${b}/courts/${c.id}`}>{c.name}</Link>
                  </h3>
                  {q.length ? q.map((m) => <Compact key={m.id} view={view} m={m} />) : <p className="text-sm text-navy/60">Nothing here.</p>}
                </section>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}

export function CourtView({ courtId }: { courtId: number }) {
  const { view } = useLive();
  const court = view.courtById.get(courtId);
  if (!court) return <Empty>Court not found.</Empty>;
  const q = view.courtQueue(courtId);
  const { now } = view.nowAndNext(courtId);
  const upcoming = q.filter((m) => m.status !== "final");
  const done = q.filter((m) => m.status === "final");
  return (
    <div className="flex flex-col gap-5">
      <PageTitle sub={`${upcoming.length} to play · ${done.length} final`}>{court.name}</PageTitle>
      {now && (
        <section aria-labelledby="cn" className="flex flex-col gap-2">
          <h2 id="cn" className="text-lg font-bold">
            {now.status === "live" ? "On court now" : "Up next"}
          </h2>
          <MatchCard view={view} m={now} showCourt={false} />
        </section>
      )}
      <section aria-labelledby="cu" className="flex flex-col gap-2">
        <h2 id="cu" className="text-lg font-bold">
          Coming up
        </h2>
        {upcoming.filter((m) => m !== now).length ? (
          upcoming.filter((m) => m !== now).map((m) => <MatchCard key={m.id} view={view} m={m} showCourt={false} />)
        ) : (
          <Empty>Nothing else scheduled on this court.</Empty>
        )}
      </section>
      {done.length > 0 && (
        <details>
          <summary className="flex min-h-12 cursor-pointer items-center text-lg font-bold">Completed ({done.length})</summary>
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
