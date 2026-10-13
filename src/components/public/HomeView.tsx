"use client";

import Link from "next/link";
import { useLive } from "./LiveProvider";
import { useFollow } from "./useFollow";
import { MatchCard, base, timeText } from "./bits";

function dateRange(start: string, end: string) {
  const f = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...o }).format(new Date(`${d}T12:00:00Z`));
  return start === end
    ? f(start, { weekday: "long", month: "long", day: "numeric" })
    : `${f(start, { weekday: "short", month: "short", day: "numeric" })} – ${f(end, { weekday: "short", month: "short", day: "numeric" })}`;
}

export function HomeView() {
  const { view, snap } = useLive();
  const t = snap.tournament;
  const { ids } = useFollow(t.slug);
  const b = base(view);
  const live = view.live();
  const updated = view.recentlyUpdated();

  const links = [
    { href: `${b}/teams`, title: "Find my team", text: "Schedule, results, standings, bracket path" },
    { href: `${b}/pools`, title: "Pools", text: "Standings and every pool match" },
    { href: `${b}/courts`, title: "Courts", text: "What's on each court now and next" },
    { href: `${b}/brackets`, title: "Brackets", text: snap.stages.some((s) => s.type === "bracket") ? "Playoff brackets" : "Posted after pool play" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h1 className="text-3xl font-bold leading-tight">{t.name}</h1>
        <p className="mt-1 text-lg">{dateRange(t.startDate, t.endDate)}</p>
        {t.venue && <p className="text-navy/75">{t.venue}</p>}
      </section>

      {ids.length > 0 && (
        <section aria-labelledby="mine" className="flex flex-col gap-3">
          <h2 id="mine" className="text-lg font-bold">
            My team{ids.length > 1 ? "s" : ""}
          </h2>
          {ids.map((id) => {
            const team = view.teamById.get(id);
            if (!team) return null;
            const next = view.teamDuties(id).find((d) => d.m.status !== "final");
            return (
              <div key={id} className="flex flex-col gap-2 rounded-lg border-2 border-gold bg-white p-3">
                <Link prefetch={false} href={`${b}/teams/${id}`} className="flex items-baseline justify-between gap-2">
                  <span className="text-lg font-bold underline-offset-2 hover:underline">{team.name}</span>
                  <span className="text-sm text-navy/70">{view.placeText(id) ?? ""}</span>
                </Link>
                {next ? (
                  <>
                    <p className="text-sm font-semibold">
                      Next: {next.role === "work" ? "working " : ""}M{next.m.number} · {next.m.status === "live" ? "Now" : timeText(view, next.m)} ·{" "}
                      {view.courtName(next.m.courtId)}
                    </p>
                    <MatchCard view={view} m={next.m} highlightTeamId={id} role={next.role === "work" ? "work" : undefined} />
                  </>
                ) : (
                  <p className="text-sm text-navy/70">No more matches scheduled.</p>
                )}
              </div>
            );
          })}
        </section>
      )}

      <nav aria-label="Quick links" className="grid grid-cols-2 gap-3">
        {links.map((l) => (
          <Link key={l.href} href={l.href} className="flex min-h-24 flex-col justify-between rounded-lg border-2 border-navy/15 bg-white p-3 hover:border-navy">
            <span className="text-lg font-bold">{l.title} →</span>
            <span className="text-sm text-navy/70">{l.text}</span>
          </Link>
        ))}
      </nav>

      {live.length > 0 && (
        <section aria-labelledby="live" className="flex flex-col gap-2">
          <h2 id="live" className="text-lg font-bold">
            Live now ({live.length})
          </h2>
          {live.map((m) => (
            <MatchCard key={m.id} view={view} m={m} />
          ))}
        </section>
      )}

      {updated.length > 0 && (
        <section aria-labelledby="upd" className="flex flex-col gap-2">
          <h2 id="upd" className="text-lg font-bold">
            Recently corrected scores
          </h2>
          {updated.map((m) => (
            <MatchCard key={m.id} view={view} m={m} />
          ))}
        </section>
      )}
    </div>
  );
}
