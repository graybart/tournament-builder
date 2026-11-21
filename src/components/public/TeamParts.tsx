"use client";

import Link from "next/link";
import { ordinal } from "@/engine/seeding";
import type { View } from "@/lib/publicView";
import { useLive } from "./LiveProvider";
import { useFollow } from "./useFollow";
import { Chip, Empty, MatchCard, hrefs, pointPct, recordText, shortCourt, timeText } from "./bits";
import { ChevronRight, StarIcon, VolleyballIcon, WhistleIcon } from "./icons";

export function FollowStar({ teamIds, label, size = "md" }: { teamIds: number[]; label: string; size?: "sm" | "md" }) {
  const { snap } = useLive();
  const f = useFollow(snap.tournament.slug);
  const on = teamIds.length > 0 && teamIds.every((id) => f.has(id));
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? `Remove ${label} from favorites` : `Add ${label} to favorites`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        f.setMany(teamIds, !on);
      }}
      className={"flex shrink-0 items-center justify-center rounded-full hover:bg-navy/8 " + (size === "sm" ? "size-9" : "size-11")}
    >
      <StarIcon filled={on} className={(size === "sm" ? "size-5 " : "size-6 ") + (on ? "text-gold" : "text-navy/40")} />
    </button>
  );
}

/** Division chip, pool chip with place, and the team's record. */
export function TeamChips({ view, teamId }: { view: View; teamId: number }) {
  const pool = view.poolOfTeam(teamId);
  const row = pool?.standings.find((r) => r.teamId === teamId);
  const rec = view.recordOf(teamId);
  const played = rec.wins + rec.losses + rec.splits;
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-xs">
      {view.multi && <Chip tone="navy">{view.divisionCode(view.teamById.get(teamId)?.divisionId)}</Chip>}
      {pool && (
        <Chip tone="gold">
          {pool.name}
          {row && pool.completed > 0 ? ` · ${ordinal(row.rank)}` : ""}
        </Chip>
      )}
      {played > 0 && (
        <span className="tabular-nums text-navy/75">
          <strong className="text-navy">{recordText(rec)}</strong> · sets {rec.setsWon}-{rec.setsLost} · {pointPct(rec)}
        </span>
      )}
    </span>
  );
}

/** Next play and work times, as on Otto's team cards. */
export function NextLines({ view, teamId }: { view: View; teamId: number }) {
  const { play, work } = view.nextDuties(teamId);
  if (!play && !work) return null;
  const line = (icon: React.ReactNode, verb: string, m: NonNullable<typeof play>) => (
    <span className="flex items-center gap-1.5">
      {icon}
      <span>
        <span className="text-navy/65">{verb}</span>{" "}
        <strong>{m.status === "live" ? "Now" : timeText(view, m)}</strong>
        {m.courtId ? <span className="text-navy/65"> · {shortCourt(view.courtName(m.courtId))}</span> : null}
      </span>
    </span>
  );
  return (
    <span className="flex flex-wrap gap-x-4 gap-y-0.5 text-sm">
      {play && line(<VolleyballIcon className="size-4 text-navy/60" />, "Plays", play)}
      {work && line(<WhistleIcon className="size-4 text-navy/60" />, "Works", work)}
    </span>
  );
}

/** Where each place in a pool goes next (fixed bracket lines show the actual match). */
export function FutureList({ view, poolId, teamId }: { view: View; poolId: number; teamId?: number }) {
  const pool = view.poolById.get(poolId);
  const futures = view.placeFutures(poolId);
  if (!pool || !futures.length) return null;
  const myPlace = teamId && pool.completed > 0 ? pool.standings.find((r) => r.teamId === teamId)?.rank : undefined;
  if (!futures.some((f) => f.stage)) return <p className="text-sm text-navy/70">Next stages haven’t been posted yet.</p>;
  return (
    <ol className="flex flex-col divide-y divide-navy/10">
      {futures.map((f) => (
        <li key={f.place} className={"flex items-start gap-3 py-2 " + (f.place === myPlace ? "-mx-3 bg-lightgold/30 px-3" : "")}>
          <span className="w-10 shrink-0 font-bold tabular-nums">{ordinal(f.place)}</span>
          <span className="min-w-0 flex-1 text-sm">
            {!f.stage ? (
              <span className="text-navy/60">Done for the day</span>
            ) : (
              <>
                <Link prefetch={false} href={hrefs.stage(view, f.stage.id)} className="font-semibold underline-offset-2 hover:underline">
                  {f.stage.name}
                </Link>
                {f.match ? (
                  <>
                    {" "}
                    · M{f.match.number} vs <span className="italic">{f.opponent}</span>
                    <span className="block text-navy/70">
                      {timeText(view, f.match)}
                      {f.match.courtId ? ` · ${view.courtName(f.match.courtId)}` : ""}
                      {f.match.work ? ` · Work: ${view.teamName(f.match.work)}` : ""}
                    </span>
                  </>
                ) : (
                  f.note && <span className="text-navy/70"> · {f.note}</span>
                )}
              </>
            )}
          </span>
          {f.place === myPlace && <Chip tone="navy">Now</Chip>}
        </li>
      ))}
    </ol>
  );
}

/** A team's future: pool-place outcomes while pool play runs, then its bracket path. */
export function TeamFuture({ view, teamId }: { view: View; teamId: number }) {
  const pool = view.poolOfTeam(teamId);
  const poolDone = !!pool && pool.total > 0 && pool.completed === pool.total;
  const brackets = view.bracketsOfTeam(teamId);
  if (pool && !poolDone) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-navy/70">Where {view.teamName(teamId)} goes depending on how it finishes in {pool.name}:</p>
        <FutureList view={view} poolId={pool.id} teamId={teamId} />
      </div>
    );
  }
  const parts = brackets.map((s) => {
    const path = view.bracketPath(teamId, s.id);
    const current = path.matches.find((m) => m.status !== "final") ?? null;
    const finish = view.bracketFinish(s.id)?.get(teamId);
    return (
      <div key={s.id} className="flex flex-col gap-2">
        <h4 className="font-bold">
          <Link prefetch={false} href={hrefs.stage(view, s.id)} className="underline-offset-2 hover:underline">
            {s.name}
          </Link>
          {path.seed ? <span className="font-normal text-navy/65"> · seed {path.seed}</span> : null}
        </h4>
        {finish ? (
          <p className="text-sm">
            Finished <strong>{ordinal(finish)}</strong> in {s.name}.
          </p>
        ) : current ? (
          <>
            <MatchCard view={view} m={current} highlightTeamId={teamId} showLabel={false} />
            {path.ifWin && (
              <p className="flex items-center gap-1 text-sm text-navy/75">
                <ChevronRight className="size-4" /> If they win: M{path.ifWin.number}, {timeText(view, path.ifWin)}
                {path.ifWin.courtId ? ` · ${view.courtName(path.ifWin.courtId)}` : ""}
              </p>
            )}
          </>
        ) : (
          <p className="text-sm text-navy/70">Out of {s.name}.</p>
        )}
      </div>
    );
  });
  if (!parts.length) return <p className="text-sm text-navy/70">{pool ? "No later matches posted for this team." : "Nothing scheduled yet."}</p>;
  return <div className="flex flex-col gap-4">{parts}</div>;
}

/** Upcoming (plays and works) or finished matches for a team. */
export function TeamMatches({ view, teamId, which }: { view: View; teamId: number; which: "upcoming" | "results" }) {
  const duties = view.teamDuties(teamId).filter((d) => (which === "results" ? d.m.status === "final" && d.role === "play" : d.m.status !== "final"));
  if (!duties.length) return <Empty>{which === "results" ? "No results yet." : "No more matches scheduled."}</Empty>;
  const list = which === "results" ? duties.slice().reverse() : duties;
  return (
    <ol className="flex flex-col gap-2">
      {list.map(({ m, role }) => (
        <li key={`${m.id}-${role}`}>
          <MatchCard view={view} m={m} highlightTeamId={teamId} role={role === "work" ? "work" : undefined} />
        </li>
      ))}
    </ol>
  );
}

/** Team detail sections: Schedule, Results, Future. Used inline, on the team page and in Favorites. */
export function TeamSections({ view, teamId }: { view: View; teamId: number }) {
  return (
    <div className="flex flex-col gap-5">
      <section aria-label="Schedule" className="flex flex-col gap-2">
        <h3 className="text-sm font-bold uppercase tracking-wide text-navy/65">Schedule</h3>
        <TeamMatches view={view} teamId={teamId} which="upcoming" />
      </section>
      <section aria-label="Future" className="flex flex-col gap-2">
        <h3 className="text-sm font-bold uppercase tracking-wide text-navy/65">Future</h3>
        <TeamFuture view={view} teamId={teamId} />
      </section>
      <section aria-label="Results" className="flex flex-col gap-2">
        <h3 className="text-sm font-bold uppercase tracking-wide text-navy/65">Results</h3>
        <TeamMatches view={view} teamId={teamId} which="results" />
      </section>
    </div>
  );
}
