"use client";

import Link from "next/link";
import { StandingsTable } from "@/components/StandingsTable";
import { useLive } from "./LiveProvider";
import { useFollow } from "./useFollow";
import { Empty, MatchCard, PageTitle, base, timeText } from "./bits";

export function TeamView({ teamId }: { teamId: number }) {
  const { view, snap } = useLive();
  const { has, toggle } = useFollow(snap.tournament.slug);
  const team = view.teamById.get(teamId);
  if (!team) return <Empty>Team not found. It may have been removed.</Empty>;

  const b = base(view);
  const duties = view.teamDuties(teamId);
  const next = duties.find((d) => d.m.status !== "final");
  const pool = view.poolOfTeam(teamId);
  const poolStage = pool ? view.stageById.get(pool.stageId) : null;
  const brackets = view.bracketsOfTeam(teamId);
  const swissStages = snap.stages.filter((s) => s.type === "swiss" && snap.swiss[s.id]?.some((r) => r.teamId === teamId));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-3">
        <PageTitle sub={[team.club !== team.name ? team.club : "", view.placeText(teamId)].filter(Boolean).join(" · ") || undefined}>
          {team.name}
        </PageTitle>
        <button
          type="button"
          onClick={() => toggle(teamId)}
          aria-pressed={has(teamId)}
          className={"btn btn-sm shrink-0 border-2 " + (has(teamId) ? "border-gold bg-lightgold/40" : "border-navy/30 bg-white")}
        >
          {has(teamId) ? "★ Following" : "☆ Follow"}
        </button>
      </div>

      {next && (
        <section aria-labelledby="next-h" className="rounded-lg bg-navy p-3 text-white">
          <h2 id="next-h" className="text-sm font-semibold uppercase tracking-wide text-lightgold">
            {next.m.status === "live" ? (next.role === "work" ? "Working now" : "Playing now") : next.role === "work" ? "Next: work duty" : "Next match"}
          </h2>
          <p className="mt-1 text-xl font-bold">
            {next.m.status === "live" ? "Now" : timeText(view, next.m)} · {view.courtName(next.m.courtId)}
          </p>
          <p className="text-white/85">
            {next.role === "work"
              ? `Work M${next.m.number}: ${view.slotName(next.m, "a").name} vs ${view.slotName(next.m, "b").name}`
              : `M${next.m.number} vs ${next.m.a === teamId ? view.slotName(next.m, "b").name : view.slotName(next.m, "a").name}`}
          </p>
          {view.isEstimate(next.m) && <p className="mt-1 text-xs text-white/70">~ times are estimates based on how each court is running.</p>}
        </section>
      )}

      <section aria-labelledby="sched-h" className="flex flex-col gap-2">
        <h2 id="sched-h" className="text-lg font-bold">
          Schedule
        </h2>
        {duties.length === 0 ? (
          <Empty>No matches scheduled yet.</Empty>
        ) : (
          duties.map(({ m, role }) => (
            <div key={m.id} className="flex flex-col gap-1">
              {role === "play" && m.status === "final" && (
                <span className="text-sm font-semibold">{view.resultFor(m, teamId)}</span>
              )}
              <MatchCard view={view} m={m} highlightTeamId={teamId} role={role === "work" ? "work" : undefined} />
            </div>
          ))
        )}
      </section>

      {pool && poolStage && (
        <section aria-labelledby="pool-h" className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="pool-h" className="text-lg font-bold">
              {pool.name} standings
            </h2>
            <Link prefetch={false} href={`${b}/pools/${pool.id}`} className="text-sm font-semibold text-darkgold underline">
              All {pool.name} matches
            </Link>
          </div>
          <div className="rounded-lg border-2 border-navy/15 bg-white p-3">
            <StandingsTable
              rows={pool.standings}
              nameOf={(id) => view.teamName(id)}
              caption={`${pool.name} standings`}
              showSplits={poolStage.format.mode === "fixed_sets"}
              highlightTeamId={teamId}
            />
            <p className="mt-2 text-xs text-navy/70">
              {pool.completed}/{pool.total} matches final{pool.completed < pool.total ? " — standings can still change." : "."}
            </p>
          </div>
        </section>
      )}

      {swissStages.map((s) => {
        const row = snap.swiss[s.id]!.find((r) => r.teamId === teamId)!;
        return (
          <section key={s.id} className="rounded-lg border-2 border-navy/15 bg-white p-3">
            <h2 className="text-lg font-bold">{s.name}</h2>
            <p>
              Currently <strong>#{row.rank}</strong> ({row.wins}-{row.losses}
              {row.splits ? `-${row.splits}` : ""}).{" "}
              <Link prefetch={false} href={`${b}/brackets/${s.id}`} className="font-semibold text-darkgold underline">
                Full {s.name} standings
              </Link>
            </p>
          </section>
        );
      })}

      <section aria-labelledby="path-h" className="flex flex-col gap-3">
        <h2 id="path-h" className="text-lg font-bold">
          Bracket path
        </h2>
        {brackets.length === 0 ? (
          <Empty>
            {snap.stages.some((s) => s.type === "bracket")
              ? "Not in a bracket based on current standings."
              : "Brackets will appear here once they're set up."}
          </Empty>
        ) : (
          brackets.map((s) => {
            const status = view.bracketStatus(s.id);
            const path = view.bracketPath(teamId, s.id);
            return (
              <div key={s.id} className="flex flex-col gap-2 rounded-lg border-2 border-navy/15 bg-white p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-bold">
                    {s.name}
                    {path.seed ? ` · Seed #${path.seed}` : ""}
                  </h3>
                  <Link prefetch={false} href={`${b}/brackets/${s.id}`} className="text-sm font-semibold text-darkgold underline">
                    Full bracket
                  </Link>
                </div>
                {status === "projected" && (
                  <p className="rounded-md bg-buzz/15 px-3 py-2 text-sm">
                    <strong>Projected</strong> from current standings. This can change until pool play is final.
                  </p>
                )}
                {path.matches.map((m) => (
                  <MatchCard key={m.id} view={view} m={m} highlightTeamId={teamId} showLabel />
                ))}
                {path.ifWin && (
                  <p className="rounded-md bg-diploma px-3 py-2 text-sm">
                    <strong>If they win:</strong> M{path.ifWin.number} {view.roundLabel(path.ifWin)} vs{" "}
                    {(() => {
                      const other = [path.ifWin.aSrc, path.ifWin.bSrc].find(
                        (x) => !(x?.kind === "winner" && path.matches.some((pm) => pm.id === x.matchId)),
                      );
                      const otherSide = other === path.ifWin.aSrc ? "a" : "b";
                      return view.slotName(path.ifWin, otherSide).name;
                    })()}{" "}
                    · {view.courtName(path.ifWin.courtId)} {timeText(view, path.ifWin)}
                  </p>
                )}
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
