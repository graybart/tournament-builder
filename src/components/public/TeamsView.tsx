"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useLive } from "./LiveProvider";
import { useFollow } from "./useFollow";
import { PageTitle, base } from "./bits";

export function TeamsView() {
  const { view, snap } = useLive();
  const { has, toggle } = useFollow(snap.tournament.slug);
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const n = q.trim().toLowerCase();
    const all = snap.teams.filter((t) => !n || t.name.toLowerCase().includes(n) || t.club.toLowerCase().includes(n));
    return all.sort((a, b) => Number(has(b.id)) - Number(has(a.id)) || a.name.localeCompare(b.name));
  }, [q, snap.teams, has]);

  return (
    <div>
      <PageTitle sub={`${snap.teams.length} teams`}>Find my team</PageTitle>
      <div className="field mb-4">
        <label htmlFor="team-search" className="sr-only">
          Search teams
        </label>
        <input
          id="team-search"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by team or club"
          autoComplete="off"
          enterKeyHint="search"
        />
      </div>
      {list.length === 0 ? (
        <p className="text-navy/70">No teams match “{q}”.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((t) => (
            <li key={t.id} className="flex items-stretch gap-2">
              <Link prefetch={false} href={`${base(view)}/teams/${t.id}`} className="flex min-h-14 flex-1 flex-col justify-center rounded-lg border-2 border-navy/15 bg-white px-3 py-2 hover:border-navy">
                <span className="font-semibold">{t.name}</span>
                <span className="text-sm text-navy/70">{[t.club !== t.name ? t.club : "", view.placeText(t.id)].filter(Boolean).join(" · ")}</span>
              </Link>
              <button
                type="button"
                onClick={() => toggle(t.id)}
                aria-pressed={has(t.id)}
                aria-label={has(t.id) ? `Stop following ${t.name}` : `Follow ${t.name}`}
                className={"w-14 shrink-0 rounded-lg border-2 text-2xl " + (has(t.id) ? "border-gold bg-lightgold/40" : "border-navy/15 bg-white")}
              >
                {has(t.id) ? "★" : "☆"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
