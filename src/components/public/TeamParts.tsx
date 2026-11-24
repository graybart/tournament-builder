"use client";

import Link from "next/link";
import { ChevronRight, ClipboardList, Star, Trophy, Volleyball } from "lucide-react";
import { ordinal } from "@/engine/seeding";
import type { View } from "@/lib/publicView";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLive } from "./LiveProvider";
import { useFollow } from "./useFollow";
import { Empty, MatchCard, hrefs, pointPct, recordText, shortCourt, timeText } from "./bits";

export function FollowStar({ teamIds, label, size = "md" }: { teamIds: number[]; label: string; size?: "sm" | "md" }) {
  const { snap } = useLive();
  const f = useFollow(snap.tournament.slug);
  const on = teamIds.length > 0 && teamIds.every((id) => f.has(id));
  return (
    <Button
      type="button"
      variant="ghost"
      size={size === "sm" ? "icon-sm" : "icon"}
      aria-pressed={on}
      aria-label={on ? `Remove ${label} from favorites` : `Add ${label} to favorites`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        f.setMany(teamIds, !on);
      }}
      className="shrink-0 rounded-full"
    >
      <Star className={cn(size === "sm" ? "size-5" : "size-6", on ? "text-gold" : "text-muted-foreground/60")} fill={on ? "currentColor" : "none"} />
    </Button>
  );
}

/** Division badge, pool badge with place, and the team's record. */
export function TeamChips({ view, teamId }: { view: View; teamId: number }) {
  const pool = view.poolOfTeam(teamId);
  const row = pool?.standings.find((r) => r.teamId === teamId);
  const rec = view.recordOf(teamId);
  const played = rec.wins + rec.losses + rec.splits;
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-xs">
      {view.multi && <Badge>{view.divisionCode(view.teamById.get(teamId)?.divisionId)}</Badge>}
      {pool && (
        <Badge variant="gold">
          {pool.name}
          {row && pool.completed > 0 ? ` · ${ordinal(row.rank)}` : ""}
        </Badge>
      )}
      {played > 0 && (
        <span className="text-muted-foreground tabular-nums">
          <strong className="text-foreground">{recordText(rec)}</strong> · sets {rec.setsWon}-{rec.setsLost} · {pointPct(rec)}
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
        <span className="text-muted-foreground">{verb}</span> <strong>{m.status === "live" ? "Now" : timeText(view, m)}</strong>
        {m.courtId ? <span className="text-muted-foreground"> · {shortCourt(view.courtName(m.courtId))}</span> : null}
      </span>
    </span>
  );
  return (
    <span className="flex flex-wrap gap-x-4 gap-y-0.5 text-sm">
      {play && line(<Volleyball className="size-4 text-muted-foreground" />, "Plays", play)}
      {work && line(<ClipboardList className="size-4 text-muted-foreground" />, "Works", work)}
    </span>
  );
}

/** Where each place in a pool goes next (fixed bracket lines show the actual match). */
export function FutureList({ view, poolId, teamId }: { view: View; poolId: number; teamId?: number }) {
  const pool = view.poolById.get(poolId);
  const futures = view.placeFutures(poolId);
  if (!pool || !futures.length) return null;
  const myPlace = teamId && pool.completed > 0 ? pool.standings.find((r) => r.teamId === teamId)?.rank : undefined;
  if (!futures.some((f) => f.stage)) return <p className="text-sm text-muted-foreground">Next stages haven’t been posted yet.</p>;
  return (
    <ol className="-mx-4 flex flex-col divide-y">
      {futures.map((f) => (
        <li key={f.place} className={cn("flex items-start gap-3 px-4 py-2.5", f.place === myPlace && "bg-gold-soft/60")}>
          <span className="w-10 shrink-0 pt-0.5 font-bold tabular-nums">{ordinal(f.place)}</span>
          <span className="min-w-0 flex-1 text-sm">
            {!f.stage ? (
              <span className="text-muted-foreground">Done for the day</span>
            ) : (
              <>
                <Link prefetch={false} href={hrefs.stage(view, f.stage.id)} className="font-semibold underline-offset-2 hover:underline">
                  {f.stage.name}
                </Link>
                {f.match ? (
                  <>
                    {" "}
                    · M{f.match.number} vs <span className="italic">{f.opponent}</span>
                    <span className="block text-muted-foreground">
                      {timeText(view, f.match)}
                      {f.match.courtId ? ` · ${view.courtName(f.match.courtId)}` : ""}
                      {view.workName(f.match) ? ` · Work: ${view.workName(f.match)!.name}` : ""}
                    </span>
                  </>
                ) : (
                  f.note && <span className="text-muted-foreground"> · {f.note}</span>
                )}
              </>
            )}
          </span>
          {f.place === myPlace && <Badge>Now</Badge>}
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
        <p className="text-sm text-muted-foreground">
          Where {view.teamName(teamId)} goes depending on how it finishes in {pool.name}:
        </p>
        <div className="rounded-xl border bg-card px-4">
          <FutureList view={view} poolId={pool.id} teamId={teamId} />
        </div>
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
          {path.seed ? <span className="font-normal text-muted-foreground"> · seed {path.seed}</span> : null}
        </h4>
        {finish ? (
          <p className="flex items-center gap-2 text-sm">
            <Trophy className="size-4 text-gold" /> Finished <strong>{ordinal(finish)}</strong> in {s.name}.
          </p>
        ) : current ? (
          <>
            <MatchCard view={view} m={current} highlightTeamId={teamId} showLabel={false} />
            {path.ifWin && (
              <p className="flex items-center gap-1 text-sm text-muted-foreground">
                <ChevronRight className="size-4" /> If they win: M{path.ifWin.number}, {timeText(view, path.ifWin)}
                {path.ifWin.courtId ? ` · ${view.courtName(path.ifWin.courtId)}` : ""}
              </p>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Out of {s.name}.</p>
        )}
      </div>
    );
  });
  if (!parts.length) return <Empty>{pool ? "No later matches posted for this team." : "Nothing scheduled yet."}</Empty>;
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

/** Team detail as tabs: Schedule, Future, Results. Used inline, on the team page and in Favorites. */
export function TeamSections({ view, teamId, defaultTab = "schedule" }: { view: View; teamId: number; defaultTab?: "schedule" | "future" | "results" }) {
  const results = view.teamDuties(teamId).filter((d) => d.m.status === "final" && d.role === "play").length;
  return (
    <Tabs defaultValue={defaultTab}>
      <TabsList aria-label="Team details">
        <TabsTrigger value="schedule">Schedule</TabsTrigger>
        <TabsTrigger value="future">Future</TabsTrigger>
        <TabsTrigger value="results">
          Results{results ? <span className="text-muted-foreground tabular-nums">{results}</span> : null}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="schedule">
        <TeamMatches view={view} teamId={teamId} which="upcoming" />
      </TabsContent>
      <TabsContent value="future">
        <TeamFuture view={view} teamId={teamId} />
      </TabsContent>
      <TabsContent value="results">
        <TeamMatches view={view} teamId={teamId} which="results" />
      </TabsContent>
    </Tabs>
  );
}
