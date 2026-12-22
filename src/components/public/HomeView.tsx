"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CalendarDays, ChevronRight, Hash, Layers, Lock, MapPin, MonitorPlay, Radio, Star, Users } from "lucide-react";
import { DEFAULT_HOME, blockTitle, type HomeBlock } from "@/lib/homeBlocks";
import type { SnapMatch } from "@/lib/snapshot";
import type { View } from "@/lib/publicView";
import { cn } from "@/lib/utils";
import { RichContent } from "@/components/RichContent";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useLive } from "./LiveProvider";
import { useLiveBoards } from "./useLiveBoards";
import { useFollow } from "./useFollow";
import { Panel, base, hrefs, shortCourt, timeText } from "./bits";
import { FavoriteCard } from "./FavoritesView";
import { SearchBox } from "./TeamsView";
import { RichText } from "./MoreView";

/** The public home page: the organizer's blocks, in the organizer's order (Settings → Home page). */
export function HomeView() {
  const { snap } = useLive();
  const blocks = (snap.tournament.home ?? DEFAULT_HOME).filter((b) => !b.hidden);
  return (
    <div className="flex flex-col gap-4">
      <h1 className="sr-only">{snap.tournament.name}</h1>
      {blocks.map((b) => (
        <Block key={b.id} block={b} />
      ))}
      <Button asChild variant="ghost" size="sm" className="self-center text-muted-foreground">
        <Link href="/admin" prefetch={false}>
          <Lock /> Organizer sign in
        </Link>
      </Button>
    </div>
  );
}

function Block({ block }: { block: HomeBlock }) {
  switch (block.type) {
    case "favorites":
      return <FavoritesBlock block={block} />;
    case "search":
      return <SearchBlock block={block} />;
    case "live":
      return <LiveBlock block={block} />;
    case "event":
      return <EventBlock block={block} />;
    case "sponsors":
      return <SponsorsBlock block={block} />;
    case "streams":
      return <StreamsBlock block={block} />;
    case "custom":
      return block.content ? (
        <Panel title={blockTitle(block)}>
          <RichContent content={block.content} />
        </Panel>
      ) : null;
  }
}

function FavoritesBlock({ block }: { block: HomeBlock }) {
  const { view, snap, mounted } = useLive();
  const { ids } = useFollow(snap.tournament.slug);
  const teams = ids.filter((id) => view.teamById.has(id)).sort((a, b) => view.teamName(a).localeCompare(view.teamName(b)));
  return (
    <section aria-labelledby="home-favorites" className="flex flex-col gap-2">
      <h2 id="home-favorites" className="flex items-center gap-2 text-lg font-bold">
        <Star className="size-5 text-gold" fill="currentColor" /> {blockTitle(block)}
      </h2>
      {!mounted ? (
        <Skeleton className="h-20 w-full rounded-xl" />
      ) : teams.length ? (
        teams.map((id) => <FavoriteCard key={id} teamId={id} defaultOpen={false} />)
      ) : (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed bg-card/60 px-6 py-6 text-center">
          <p className="max-w-sm text-sm text-muted-foreground">
            Mark teams as favorites with the <Star className="inline size-4 text-gold" fill="currentColor" aria-label="star" /> and they&rsquo;ll show up here, with their
            next match. Favorites stay on this device.
          </p>
          <Button asChild size="sm" variant="outline">
            <Link prefetch={false} href={`${base(view)}/teams`}>
              Find a team
            </Link>
          </Button>
        </div>
      )}
    </section>
  );
}

interface Hit {
  key: string;
  href: string;
  icon: typeof Users;
  title: string;
  sub: string;
}

/** Search teams, clubs, courts, match numbers and schedules. */
function search(view: View, raw: string): { label: string; hits: Hit[] }[] {
  const q = raw.trim().toLowerCase();
  if (!q) return [];
  const has = (s: string) => s.toLowerCase().includes(q);
  const groups: { label: string; hits: Hit[] }[] = [];

  const teams = view.snap.teams.filter((t) => has(t.name) || has(t.club)).sort((a, b) => a.name.localeCompare(b.name));
  groups.push({
    label: "Teams",
    hits: teams.slice(0, 8).map((t) => ({ key: `t${t.id}`, href: hrefs.team(view, t.id), icon: Users, title: t.name, sub: [t.club, view.multi ? view.division(t.divisionId)?.name : ""].filter(Boolean).join(" · ") })),
  });

  // "3", "court 3", "ct 3" all find Court 3.
  const courtQ = q.replace(/^(court|ct)\s*/, "");
  const courts = view.snap.courts.filter((c) => has(c.name) || (courtQ && c.name.toLowerCase().replace(/\D/g, "") === courtQ));
  groups.push({
    label: "Courts",
    hits: courts.slice(0, 6).map((c) => {
      const { now } = view.nowAndNext(c.id);
      return { key: `c${c.id}`, href: hrefs.court(view, c.id), icon: MapPin, title: c.name, sub: now && !now.ph ? `Now: M${now.number} · ${view.slotName(now, "a").name} vs ${view.slotName(now, "b").name}` : "Court schedule" };
    }),
  });

  // "12" or "M12" finds match 12; also a match's tag ("PI2", "B3").
  const num = q.replace(/^m(atch)?\s*#?/, "");
  const matches = view.snap.matches.filter((m) => (/^\d+$/.test(num) && String(m.number) === num) || (m.tag && m.tag.toLowerCase() === q));
  groups.push({
    label: "Matches",
    hits: matches.slice(0, 6).map((m) => ({
      key: `m${m.id}`,
      href: m.courtId ? hrefs.court(view, m.courtId) : m.a ? hrefs.team(view, m.a) : base(view),
      icon: Hash,
      title: `M${m.number}${m.tag ? ` (${m.tag})` : ""}: ${view.slotName(m, "a").name} vs ${view.slotName(m, "b").name}`,
      sub: [m.status === "final" ? "Final" : m.status === "live" ? "Live now" : timeText(view, m), m.courtId ? view.courtName(m.courtId) : ""].filter(Boolean).join(" · "),
    })),
  });

  const schedules: Hit[] = [];
  for (const s of view.snap.stages) {
    if (s.type === "pool") {
      for (const p of view.poolsOfStage(s.id)) if (has(p.name)) schedules.push({ key: `p${p.id}`, href: hrefs.pool(view, p.id), icon: Layers, title: p.name, sub: s.name });
    } else if (has(s.name)) schedules.push({ key: `s${s.id}`, href: hrefs.stage(view, s.id), icon: Layers, title: s.name, sub: s.type === "swiss" ? "Swiss" : "Bracket" });
  }
  groups.push({ label: "Schedules", hits: schedules.slice(0, 6) });
  return groups.filter((g) => g.hits.length);
}

function SearchBlock({ block }: { block: HomeBlock }) {
  const { view } = useLive();
  const [q, setQ] = useState("");
  const groups = useMemo(() => search(view, q), [view, q]);
  return (
    <section aria-labelledby="home-search" className="flex flex-col gap-2">
      <h2 id="home-search" className="sr-only">
        {blockTitle(block)}
      </h2>
      <SearchBox value={q} onChange={setQ} placeholder="Team, club, court, match # or pool" label={blockTitle(block)} />
      {q.trim() && (
        <div className="overflow-hidden rounded-xl border bg-card shadow-xs" role="region" aria-label="Search results">
          {!groups.length ? (
            <p className="px-4 py-3 text-sm text-muted-foreground">Nothing matches &ldquo;{q.trim()}&rdquo;.</p>
          ) : (
            groups.map((g) => (
              <div key={g.label}>
                <h3 className="border-b bg-muted/50 px-4 py-1 text-xs font-bold tracking-wider text-muted-foreground uppercase">{g.label}</h3>
                <ul className="divide-y">
                  {g.hits.map((h) => (
                    <li key={h.key}>
                      <Link prefetch={false} href={h.href} className="flex min-h-12 items-center gap-3 px-4 py-2 transition-colors hover:bg-accent">
                        <h.icon className="size-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{h.title}</span>
                          {h.sub && <span className="block truncate text-xs text-muted-foreground">{h.sub}</span>}
                        </span>
                        <ChevronRight className="size-4 text-muted-foreground" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
}

/** Every match being played now, with its live score (court scoreboard) or the sets so far. */
function LiveBlock({ block }: { block: HomeBlock }) {
  const { view, snap } = useLive();
  const { forMatch } = useLiveBoards();
  const live = snap.matches
    .filter((m) => m.status === "live")
    .sort((a, b) => (snap.courts.findIndex((c) => c.id === a.courtId) - snap.courts.findIndex((c) => c.id === b.courtId)) || a.number - b.number);
  const next = view.sorted(snap.matches.filter((m) => m.status === "scheduled" && !m.ph && m.a && m.b))[0];
  return (
    <Panel title={<span className="flex items-center gap-2">{blockTitle(block)} {live.length > 0 && <Badge variant="live">{live.length} LIVE</Badge>}</span>}>
      {!live.length ? (
        <p className="text-sm text-muted-foreground">
          No matches in progress right now.{next ? ` Next up: M${next.number} at ${timeText(view, next)}${next.courtId ? ` on ${view.courtName(next.courtId)}` : ""}.` : ""}
        </p>
      ) : (
        <ul className="-mx-1 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {live.map((m) => (
            <li key={m.id}>
              <LiveCard view={view} m={m} board={forMatch(m)} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function LiveCard({ view, m, board }: { view: View; m: SnapMatch; board: ReturnType<ReturnType<typeof useLiveBoards>["forMatch"]> }) {
  const st = board?.state;
  // Live points from the scoreboard when there is one; otherwise sets won so far.
  const sets = st ? (st.sets ?? []).map((x) => ({ a: x.left, b: x.right })) : m.sets;
  const won = (s: "a" | "b") => sets.filter((x) => (s === "a" ? x.a > x.b : x.b > x.a)).length;
  const row = (s: "a" | "b") => {
    const { name } = view.slotName(m, s);
    return (
      <span className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-semibold">{name}</span>
        <span className="w-5 text-right text-sm text-muted-foreground tabular-nums">{won(s)}</span>
        {st && <span className="w-8 text-right text-lg font-black tabular-nums">{s === "a" ? st.left : st.right}</span>}
      </span>
    );
  };
  return (
    <Link prefetch={false} href={m.courtId ? hrefs.court(view, m.courtId) : base(view)} className={cn("flex flex-col gap-1 rounded-xl border bg-card p-3 shadow-xs transition-colors hover:bg-accent", st && "border-live/40")}>
      <span className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="font-bold text-foreground">{m.courtId ? shortCourt(view.courtName(m.courtId)) : "Court TBD"}</span>
        <span>M{m.number}</span>
        <span className="flex-1" />
        {st ? (
          <span className="flex items-center gap-1 font-bold text-live">
            <Radio className="size-3.5 animate-pulse" /> Set {st.set ?? sets.length + 1}
          </span>
        ) : (
          <span>{sets.length ? `${sets.length} set${sets.length === 1 ? "" : "s"} played` : "Started"}</span>
        )}
      </span>
      {row("a")}
      {row("b")}
    </Link>
  );
}

const fmtDate = (d: string) => new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));

function EventBlock({ block }: { block: HomeBlock }) {
  const { snap } = useLive();
  const t = snap.tournament;
  const dates = t.startDate === t.endDate ? fmtDate(t.startDate) : `${fmtDate(t.startDate)} – ${fmtDate(t.endDate)}`;
  return (
    <section aria-labelledby="home-event" className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <div className="flex flex-col items-center gap-2 bg-header px-6 py-6 text-center text-header-foreground">
        {t.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- organizer-supplied URL, any host
          <img src={t.logoUrl} alt={`${t.name} logo`} className="max-h-24 max-w-[60%] rounded-lg bg-white object-contain p-2" />
        ) : null}
        <h2 id="home-event" className="text-xl font-bold">
          {block.title || t.name}
        </h2>
        <p className="flex items-center gap-1.5 text-sm text-header-foreground/85">
          <CalendarDays className="size-4" /> {dates}
        </p>
        {t.venue && (
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(t.venue)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 text-sm font-semibold text-[#debd88] underline-offset-2 hover:underline"
          >
            <MapPin className="size-4" /> {t.venue}
          </a>
        )}
      </div>
      {(block.content || t.about.trim()) && (
        <div className="p-4">{block.content ? <RichContent content={block.content} /> : <RichText text={t.about} />}</div>
      )}
    </section>
  );
}

function SponsorsBlock({ block }: { block: HomeBlock }) {
  const sponsors = block.sponsors ?? [];
  if (!sponsors.length && !block.content) return null;
  return (
    <Panel title={blockTitle(block)}>
      {sponsors.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {sponsors.map((s, i) => {
            const inner = s.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- organizer-supplied URL, any host
              <img src={s.logoUrl} alt={s.name || "Sponsor"} className="max-h-16 max-w-full object-contain" loading="lazy" />
            ) : (
              <span className="text-center font-bold">{s.name}</span>
            );
            return (
              <li key={i}>
                {s.url ? (
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="flex h-24 items-center justify-center rounded-lg border bg-white p-3 transition-shadow hover:shadow-md" title={s.name}>
                    {inner}
                  </a>
                ) : (
                  <span className="flex h-24 items-center justify-center rounded-lg border bg-white p-3" title={s.name}>
                    {inner}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {block.content && <RichContent content={block.content} className={cn(sponsors.length > 0 && "mt-3")} />}
    </Panel>
  );
}

function StreamsBlock({ block }: { block: HomeBlock }) {
  const { view, snap } = useLive();
  const courts = snap.courts.filter((c) => c.stream);
  if (!courts.length) return null;
  return (
    <Panel title={blockTitle(block)} right={<Link prefetch={false} href={`${base(view)}/streams`} className="text-sm font-semibold text-link">All streams</Link>}>
      <ul className="flex flex-wrap gap-2">
        {courts.map((c) => (
          <li key={c.id}>
            <Button asChild variant="outline" size="sm">
              <a href={c.stream!} target="_blank" rel="noopener noreferrer">
                <MonitorPlay /> {c.name}
              </a>
            </Button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
