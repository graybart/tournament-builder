"use client";

import Link from "next/link";
import { useState } from "react";
import { useLive } from "./LiveProvider";
import { useFollow } from "./useFollow";
import { Segmented, base } from "./bits";
import { ChevronDown, ChevronRight, StarIcon } from "./icons";
import { FollowStar, NextLines, TeamChips, TeamFuture, TeamMatches } from "./TeamParts";

type Tab = "schedule" | "results" | "future";

/** Followed teams as collapsible cards with Schedule / Results / Future tabs. */
export function FavoritesView() {
  const { view, snap, mounted } = useLive();
  const { ids } = useFollow(snap.tournament.slug);
  const teams = ids.filter((id) => view.teamById.has(id)).sort((a, b) => view.teamName(a).localeCompare(view.teamName(b)));
  if (!mounted) return null;
  if (!teams.length) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border-2 border-dashed border-navy/20 bg-white/60 px-6 py-10 text-center">
        <StarIcon className="size-10 text-gold" />
        <h1 className="text-lg font-bold">No favorites yet</h1>
        <p className="text-navy/75">Tap the star next to a team or club to keep its schedule here. Favorites stay on this device.</p>
        <Link prefetch={false} href={`${base(view)}/teams`} className="btn-primary">
          Find a team
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-xl font-bold">Favorites</h1>
      {teams.map((id) => (
        <FavoriteCard key={id} teamId={id} />
      ))}
    </div>
  );
}

function FavoriteCard({ teamId }: { teamId: number }) {
  const { view } = useLive();
  const [open, setOpen] = useState(true);
  const [tab, setTab] = useState<Tab>("schedule");
  return (
    <article className="rounded-xl border border-navy/12 bg-white shadow-sm">
      <div className={"flex items-start gap-1 rounded-t-xl bg-white py-1 pl-1 pr-2 " + (open ? "sticky top-14 z-20 border-b border-navy/10" : "")}>
        <FollowStar teamIds={[teamId]} label={view.teamName(teamId)} size="sm" />
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-12 min-w-0 flex-1 flex-col gap-1 py-1.5 text-left">
          <span className="flex w-full items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-bold">{view.teamName(teamId)}</span>
            {open ? <ChevronDown className="size-5 text-navy/50" /> : <ChevronRight className="size-5 text-navy/50" />}
          </span>
          <TeamChips view={view} teamId={teamId} />
          <NextLines view={view} teamId={teamId} />
        </button>
      </div>
      {open && (
        <div className="flex flex-col gap-3 p-3">
          <Segmented
            label="Team details"
            size="sm"
            value={tab}
            onChange={setTab}
            options={[
              { value: "schedule", label: "Schedule" },
              { value: "results", label: "Results" },
              { value: "future", label: "Future" },
            ]}
          />
          {tab === "schedule" && <TeamMatches view={view} teamId={teamId} which="upcoming" />}
          {tab === "results" && <TeamMatches view={view} teamId={teamId} which="results" />}
          {tab === "future" && <TeamFuture view={view} teamId={teamId} />}
        </div>
      )}
    </article>
  );
}
