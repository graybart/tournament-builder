"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowUpRight, ChevronDown, Search } from "lucide-react";
import type { View } from "@/lib/publicView";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { useLive } from "./LiveProvider";
import { Empty, Segmented, hrefs } from "./bits";
import { FollowStar, NextLines, TeamChips, TeamSections } from "./TeamParts";

interface Club {
  name: string;
  teamIds: number[];
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N} ]/gu, "");

export function SearchBox({ value, onChange, placeholder, label }: { value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input
        type="search"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        className="rounded-full pl-10"
      />
    </div>
  );
}

/** Clubs (expandable) → teams (expandable inline), with search — like Otto's Teams tab. */
export function TeamsView() {
  const { view, snap } = useLive();
  const [q, setQ] = useState("");
  const [div, setDiv] = useState<number>(0);
  const [openClubs, setOpenClubs] = useState<Set<string>>(new Set());

  const clubs = useMemo(() => {
    const map = new Map<string, number[]>();
    for (const t of snap.teams) {
      if (div && t.divisionId !== div) continue;
      const c = t.club.trim() || "Other teams";
      map.set(c, [...(map.get(c) ?? []), t.id]);
    }
    return [...map.entries()]
      .map(([name, teamIds]): Club => ({ name, teamIds: teamIds.sort((a, b) => view.teamName(a).localeCompare(view.teamName(b))) }))
      .sort((a, b) => (a.name === "Other teams" ? 1 : b.name === "Other teams" ? -1 : a.name.localeCompare(b.name)));
  }, [snap.teams, div, view]);

  const query = norm(q.trim());
  const filtered = query
    ? clubs
        .map((c) => (norm(c.name).includes(query) ? c : { ...c, teamIds: c.teamIds.filter((id) => norm(view.teamName(id)).includes(query)) }))
        .filter((c) => c.teamIds.length)
    : clubs;
  // Without clubs (every team its own "club" or none), show teams directly.
  const flat = clubs.length === 1 || clubs.every((c) => c.teamIds.length === 1);

  return (
    <div className="flex flex-col gap-3">
      <h1 className="sr-only">Teams</h1>
      <SearchBox value={q} onChange={setQ} placeholder="Team or club name" label="Search teams or clubs" />
      {view.multi && (
        <Segmented
          label="Division"
          size="sm"
          value={div}
          onChange={setDiv}
          options={[{ value: 0, label: "All" }, ...snap.divisions.map((d) => ({ value: d.id, label: d.code || d.name }))]}
        />
      )}
      {!filtered.length && <Empty>No teams match “{q}”.</Empty>}
      {flat ? (
        <ul className="flex flex-col gap-2">
          {filtered
            .flatMap((c) => c.teamIds)
            .sort((a, b) => view.teamName(a).localeCompare(view.teamName(b)))
            .map((id) => (
              <li key={id}>
                <TeamCard view={view} teamId={id} />
              </li>
            ))}
        </ul>
      ) : (
        <ul className="flex flex-col gap-2">
          {filtered.map((c) => {
            const open = !!query || openClubs.has(c.name);
            const divs = view.multi ? [...new Set(c.teamIds.map((id) => view.divisionCode(view.teamById.get(id)?.divisionId)))] : [];
            return (
              <li key={c.name}>
                <Collapsible
                  open={open}
                  onOpenChange={(o) =>
                    setOpenClubs((s) => {
                      const n = new Set(s);
                      if (o) n.add(c.name);
                      else n.delete(c.name);
                      return n;
                    })
                  }
                  className="overflow-hidden rounded-xl border bg-card shadow-xs"
                >
                  <div className="flex items-center gap-1 pr-3 pl-1">
                    <FollowStar teamIds={c.teamIds} label={c.name} />
                    <CollapsibleTrigger className="group flex min-h-14 min-w-0 flex-1 items-center gap-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                      <span className="min-w-0 flex-1 truncate font-bold">{c.name}</span>
                      {divs.map((d) => (
                        <Badge key={d} variant="secondary">
                          {d}
                        </Badge>
                      ))}
                      <span className="shrink-0 text-sm text-muted-foreground">
                        {c.teamIds.length} team{c.teamIds.length === 1 ? "" : "s"}
                      </span>
                      <ChevronDown className="size-5 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
                    </CollapsibleTrigger>
                  </div>
                  <CollapsibleContent>
                    <ul className="flex flex-col gap-2 border-t bg-muted/50 p-2">
                      {c.teamIds.map((id) => (
                        <li key={id}>
                          <TeamCard view={view} teamId={id} />
                        </li>
                      ))}
                    </ul>
                  </CollapsibleContent>
                </Collapsible>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** A team in a list. Tapping opens its schedule inline, with a sticky header. */
export function TeamCard({ view, teamId, defaultOpen = false }: { view: View; teamId: number; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const t = view.teamById.get(teamId);
  if (!t) return null;
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="rounded-xl border bg-card text-card-foreground shadow-xs">
      <div className={cn("flex items-start gap-1 rounded-t-xl bg-card py-1 pr-2 pl-1", open && "sticky top-14 z-20 border-b")}>
        <FollowStar teamIds={[teamId]} label={t.name} size="sm" />
        <CollapsibleTrigger className="group flex min-h-12 min-w-0 flex-1 flex-col gap-1 py-1.5 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <span className="flex w-full items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-bold">{t.name}</span>
            <ChevronDown className="size-5 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
          </span>
          <TeamChips view={view} teamId={teamId} />
          {!open && <NextLines view={view} teamId={teamId} />}
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent>
        <div className="flex flex-col gap-3 p-3">
          <TeamSections view={view} teamId={teamId} />
          <Link prefetch={false} href={hrefs.team(view, teamId)} className="inline-flex items-center gap-1 self-start text-sm font-semibold text-link hover:underline">
            Open team page <ArrowUpRight className="size-4" />
          </Link>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
