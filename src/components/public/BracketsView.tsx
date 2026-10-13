"use client";

import Link from "next/link";
import { BracketView } from "@/components/BracketView";
import { StandingsTable } from "@/components/StandingsTable";
import { buildBracketRounds } from "@/lib/bracketView";
import { useLive } from "./LiveProvider";
import { Empty, MatchCard, PageTitle, base } from "./bits";

const STATUS_TEXT = {
  projected: "Projected from current standings — can change until pool play is final.",
  set: "Seeds are set. Play hasn’t started.",
  underway: "In progress.",
  done: "Complete.",
} as const;

export function BracketsView() {
  const { view, snap } = useLive();
  const stages = snap.stages.filter((s) => s.type !== "pool");
  if (!stages.length) return <Empty>Brackets will be posted here after pool play.</Empty>;
  return (
    <div>
      <PageTitle>Brackets</PageTitle>
      <ul className="flex flex-col gap-3">
        {stages.map((s) => {
          const count = s.type === "swiss" ? (snap.swiss[s.id]?.length ?? 0) : (snap.seeds[s.id]?.length ?? 0);
          return (
            <li key={s.id}>
              <Link prefetch={false} href={`${base(view)}/brackets/${s.id}`} className="flex min-h-16 flex-col justify-center rounded-lg border-2 border-navy/15 bg-white px-3 py-2 hover:border-navy">
                <span className="text-lg font-bold">{s.name} →</span>
                <span className="text-sm text-navy/70">
                  {count} teams ·{" "}
                  {s.type === "swiss"
                    ? `${s.rounds} Swiss rounds`
                    : STATUS_TEXT[view.bracketStatus(s.id)].replace(/ —.*$/, "").replace(/\.$/, "")}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function BracketStageView({ stageId }: { stageId: number }) {
  const { view, snap } = useLive();
  const s = view.stageById.get(stageId);
  if (!s || s.type === "pool") return <Empty>Bracket not found.</Empty>;
  const ms = snap.matches.filter((m) => m.stageId === stageId);

  if (s.type === "swiss") {
    const rows = snap.swiss[stageId] ?? [];
    const rounds = [...new Set(ms.map((m) => m.round))].sort((a, b) => a - b);
    return (
      <div className="flex flex-col gap-5">
        <PageTitle sub={`${rows.length} teams · ${rounds.length} of ${s.rounds} rounds posted`}>{s.name}</PageTitle>
        <section className="rounded-lg border-2 border-navy/15 bg-white p-3" aria-label="Standings">
          <StandingsTable rows={rows} nameOf={(id) => view.teamName(id)} caption={`${s.name} standings`} showSplits={s.format.mode === "fixed_sets"} />
        </section>
        {rounds
          .slice()
          .reverse()
          .map((r) => (
            <section key={r} aria-labelledby={`r${r}`} className="flex flex-col gap-2">
              <h2 id={`r${r}`} className="text-lg font-bold">
                Round {r}
              </h2>
              {view.sorted(ms.filter((m) => m.round === r)).map((m) => (
                <MatchCard key={m.id} view={view} m={m} showLabel={false} />
              ))}
              {s.byes[r - 1] ? <p className="text-sm italic text-navy/70">Bye: {view.teamName(s.byes[r - 1]!)}</p> : null}
            </section>
          ))}
        {!rounds.length && <Empty>Round 1 will be posted when pool play is final.</Empty>}
      </div>
    );
  }

  const status = view.bracketStatus(stageId);
  const rounds = buildBracketRounds(
    ms.map((m) => ({
      id: m.id,
      number: m.number,
      round: m.round,
      bracketPos: m.pos,
      teamAId: m.a,
      teamBId: m.b,
      teamASource: m.aSrc,
      teamBSource: m.bSrc,
      courtId: m.courtId,
      estStart: view.startOf(m),
      actualStart: m.start ? new Date(m.start) : null,
      status: m.status,
      sets: m.sets,
      scoreChangedAt: m.changedAt ? new Date(m.changedAt) : null,
      needsReview: m.review,
      reviewReason: m.review ? "Score under review by organizers." : null,
    })),
    s.format,
    snap.seeds[stageId] ?? [],
    (id) => view.teamName(id),
    (id) => view.courtName(id),
    view.tz,
    view.now,
  );
  return (
    <div className="flex flex-col gap-4">
      <PageTitle sub={`${snap.seeds[stageId]?.length ?? 0} teams`}>{s.name}</PageTitle>
      <p className={"rounded-md px-3 py-2 text-sm " + (status === "projected" ? "bg-buzz/15 font-medium" : "bg-diploma")}>
        {status === "projected" ? (
          <>
            <strong>Projected</strong> from current standings — teams can change until pool play is final.
          </>
        ) : (
          STATUS_TEXT[status]
        )}
      </p>
      <BracketView rounds={rounds} label={s.name} teamHrefBase={`${base(view)}/teams`} />
    </div>
  );
}
