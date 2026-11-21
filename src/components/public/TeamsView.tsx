"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { View } from "@/lib/publicView";
import { useLive } from "./LiveProvider";
import { Empty, Segmented, hrefs } from "./bits";
import { ChevronDown, ChevronRight, SearchIcon } from "./icons";
import { FollowStar, NextLines, TeamChips, TeamSections } from "./TeamParts";

interface Club {
  name: string;
  teamIds: number[];
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N} ]/gu, "");

/** Clubs (expandable) → teams (expandable inline), with search — like Otto's Teams tab. */
export function TeamsView() {
  const { view, snap } = useLive();
  const [q, setQ] = useState("");
  const [div, setDiv] = useState<number | 0>(0);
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
      <label className="relative block">
        <span className="sr-only">Search teams or clubs</span>
        <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-navy/45" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Team or club name"
          className="rounded-full border-navy/20 pl-10 shadow-sm"
          autoComplete="off"
        />
      </label>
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
            return (
              <li key={c.name} className="overflow-hidden rounded-xl border border-navy/12 bg-white shadow-sm">
                <div className="flex items-center gap-1 pl-1 pr-3">
                  <FollowStar teamIds={c.teamIds} label={c.name} />
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() =>
                      setOpenClubs((s) => {
                        const n = new Set(s);
                        if (n.has(c.name)) n.delete(c.name);
                        else n.add(c.name);
                        return n;
                      })
                    }
                    className="flex min-h-14 min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <span className="min-w-0 flex-1 truncate font-bold">{c.name}</span>
                    <span className="shrink-0 text-sm text-navy/65">
                      {c.teamIds.length} team{c.teamIds.length === 1 ? "" : "s"}
                    </span>
                    {open ? <ChevronDown className="size-5 text-navy/50" /> : <ChevronRight className="size-5 text-navy/50" />}
                  </button>
                </div>
                {open && (
                  <ul className="flex flex-col gap-2 border-t border-navy/10 bg-diploma/60 p-2">
                    {c.teamIds.map((id) => (
                      <li key={id}>
                        <TeamCard view={view} teamId={id} />
                      </li>
                    ))}
                  </ul>
                )}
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
    <article className="rounded-lg border border-navy/12 bg-white shadow-sm">
      <div className={"flex items-start gap-1 rounded-t-lg bg-white py-1 pl-1 pr-2 " + (open ? "sticky top-14 z-20 border-b border-navy/10" : "")}>
        <FollowStar teamIds={[teamId]} label={t.name} size="sm" />
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-12 min-w-0 flex-1 flex-col gap-1 py-1.5 text-left">
          <span className="flex w-full items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-bold">{t.name}</span>
            {open ? <ChevronDown className="size-5 text-navy/50" /> : <ChevronRight className="size-5 text-navy/50" />}
          </span>
          <TeamChips view={view} teamId={teamId} />
          {!open && <NextLines view={view} teamId={teamId} />}
        </button>
      </div>
      {open && (
        <div className="flex flex-col gap-3 p-3">
          <TeamSections view={view} teamId={teamId} />
          <Link prefetch={false} href={hrefs.team(view, teamId)} className="self-start text-sm font-semibold text-darkgold underline">
            Open team page
          </Link>
        </div>
      )}
    </article>
  );
}
