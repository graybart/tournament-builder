"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronDown, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";
import { useLive } from "./LiveProvider";
import { useFollow } from "./useFollow";
import { base } from "./bits";
import { FollowStar, NextLines, TeamChips, TeamSections } from "./TeamParts";

/** Followed teams as collapsible cards with Schedule / Future / Results tabs. */
export function FavoritesView() {
  const { view, snap, mounted } = useLive();
  const { ids } = useFollow(snap.tournament.slug);
  const teams = ids.filter((id) => view.teamById.has(id)).sort((a, b) => view.teamName(a).localeCompare(view.teamName(b)));
  if (!mounted) return <Skeleton className="h-32 w-full rounded-xl" />;
  if (!teams.length) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed bg-card/60 px-6 py-10 text-center">
        <span className="flex size-14 items-center justify-center rounded-full bg-gold-soft">
          <Star className="size-7 text-gold" fill="currentColor" />
        </span>
        <h1 className="text-lg font-bold">No favorites yet</h1>
        <p className="max-w-xs text-sm text-muted-foreground">Tap the star next to a team or club to keep its schedule here. Favorites stay on this device.</p>
        <Button asChild>
          <Link prefetch={false} href={`${base(view)}/teams`}>
            Find a team
          </Link>
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-xl font-bold tracking-tight">Favorites</h1>
      {teams.map((id) => (
        <FavoriteCard key={id} teamId={id} />
      ))}
    </div>
  );
}

export function FavoriteCard({ teamId, defaultOpen = true }: { teamId: number; defaultOpen?: boolean }) {
  const { view } = useLive();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="rounded-xl border bg-card text-card-foreground shadow-xs">
      <div className={cn("flex items-start gap-1 rounded-t-xl bg-card py-1 pr-2 pl-1", open && "sticky top-14 z-20 border-b")}>
        <FollowStar teamIds={[teamId]} label={view.teamName(teamId)} size="sm" />
        <CollapsibleTrigger className="group flex min-h-12 min-w-0 flex-1 flex-col gap-1 py-1.5 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <span className="flex w-full items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-bold">{view.teamName(teamId)}</span>
            <ChevronDown className="size-5 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
          </span>
          <TeamChips view={view} teamId={teamId} />
          <NextLines view={view} teamId={teamId} />
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent>
        <div className="p-3">
          <TeamSections view={view} teamId={teamId} />
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
