"use client";

import Link from "next/link";
import { useLive } from "./LiveProvider";
import { Empty, hrefs } from "./bits";
import { FollowStar, NextLines, TeamChips, TeamSections } from "./TeamParts";

/** Full page for one team (shareable link). */
export function TeamView({ teamId }: { teamId: number }) {
  const { view } = useLive();
  const t = view.teamById.get(teamId);
  if (!t) return <Empty>Team not found.</Empty>;
  const pool = view.poolOfTeam(teamId);
  const div = view.divisionOfTeam(teamId);
  return (
    <div className="flex flex-col gap-4">
      <div className="sticky top-14 z-20 -mx-4 border-b border-navy/10 bg-diploma/95 px-4 py-2 backdrop-blur">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-bold leading-tight">{t.name}</h1>
            {t.club && <p className="text-sm text-navy/70">{t.club}</p>}
          </div>
          <FollowStar teamIds={[teamId]} label={t.name} />
        </div>
        <div className="mt-1 flex flex-col gap-1">
          <TeamChips view={view} teamId={teamId} />
          <NextLines view={view} teamId={teamId} />
        </div>
      </div>
      <TeamSections view={view} teamId={teamId} />
      <nav className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold text-darkgold">
        {pool && (
          <Link prefetch={false} href={hrefs.pool(view, pool.id)} className="underline">
            {pool.name} standings
          </Link>
        )}
        {div && (
          <Link prefetch={false} href={hrefs.division(view, div.id)} className="underline">
            {view.multi ? div.name : "Full schedule"}
          </Link>
        )}
      </nav>
    </div>
  );
}
