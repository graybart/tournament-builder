"use client";

import Link from "next/link";
import { CalendarDays, ChevronRight, Info, Lock, MapPin, MonitorPlay } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useLive } from "./LiveProvider";
import { Empty, SectionLabel, base, hrefs, timeText } from "./bits";

export function MoreView() {
  const { view, snap } = useLive();
  const streams = snap.courts.filter((c) => c.stream).length + snap.matches.filter((m) => m.stream).length;
  const items = [
    { href: `${base(view)}/about`, label: "About Event", sub: snap.tournament.venue || "Dates, location and info", icon: Info },
    ...(streams ? [{ href: `${base(view)}/streams`, label: "Online Streaming", sub: "Watch courts live", icon: MonitorPlay }] : []),
  ];
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-xl font-bold tracking-tight">More</h1>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-xs">
        {items.map((it) => (
          <li key={it.href}>
            <Link prefetch={false} href={it.href} className="flex min-h-16 items-center gap-3 px-4 transition-colors hover:bg-accent">
              <span className="flex size-10 items-center justify-center rounded-lg bg-muted">
                <it.icon className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{it.label}</span>
                <span className="block truncate text-sm text-muted-foreground">{it.sub}</span>
              </span>
              <ChevronRight className="size-5 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
      <Button asChild variant="ghost" size="sm" className="self-start text-muted-foreground">
        <Link href="/admin" prefetch={false}>
          <Lock /> Organizer sign in
        </Link>
      </Button>
    </div>
  );
}

const fmtDate = (d: string) =>
  new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));

/** Turn plain text into paragraphs, with bare URLs as links. */
function RichText({ text }: { text: string }) {
  const paras = text.split(/\n{2,}/).filter((p) => p.trim());
  return (
    <div className="flex flex-col gap-3 leading-relaxed">
      {paras.map((p, i) => (
        <p key={i} className="whitespace-pre-line">
          {p.split(/(https?:\/\/[^\s)]+)/g).map((part, j) =>
            /^https?:\/\//.test(part) ? (
              <a key={j} href={part} target="_blank" rel="noopener noreferrer" className="font-semibold break-all text-link underline">
                {part}
              </a>
            ) : (
              part
            ),
          )}
        </p>
      ))}
    </div>
  );
}

export function AboutView() {
  const { snap } = useLive();
  const t = snap.tournament;
  const dates = t.startDate === t.endDate ? fmtDate(t.startDate) : `${fmtDate(t.startDate)} – ${fmtDate(t.endDate)}`;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-center gap-3 rounded-xl bg-header px-6 py-8 text-center text-header-foreground shadow-sm">
        {t.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- organizer-supplied URL, any host
          <img src={t.logoUrl} alt={`${t.name} logo`} className="max-h-28 max-w-[70%] rounded-lg bg-white object-contain p-2" />
        ) : (
          <span aria-hidden className="flex size-16 items-center justify-center rounded-xl bg-gold text-3xl font-black text-[#051e39]">
            {t.name.slice(0, 1)}
          </span>
        )}
        <h1 className="text-2xl font-bold">{t.name}</h1>
        <p className="flex items-center gap-1.5 text-header-foreground/85">
          <CalendarDays className="size-4" /> {dates}
        </p>
        {t.venue && (
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(t.venue)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 font-semibold text-[#debd88] underline-offset-2 hover:underline"
          >
            <MapPin className="size-4" /> {t.venue}
          </a>
        )}
      </div>
      {t.about.trim() ? (
        <Card>
          <CardContent>
            <RichText text={t.about} />
          </CardContent>
        </Card>
      ) : (
        <Empty>More event information will be posted here.</Empty>
      )}
    </div>
  );
}

export function StreamsView() {
  const { view, snap } = useLive();
  const courts = snap.courts.filter((c) => c.stream);
  const matchStreams = view.sorted(snap.matches.filter((m) => m.stream && m.status !== "final"));
  if (!courts.length && !matchStreams.length) return <Empty>No streams have been posted for this event.</Empty>;
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-bold tracking-tight">Online Streaming</h1>
      {courts.length > 0 && (
        <ul className="flex flex-col gap-2">
          {courts.map((c) => {
            const { now, next } = view.nowAndNext(c.id);
            const m = now ?? next;
            return (
              <li key={c.id} className="flex items-center gap-3 rounded-xl border bg-card p-3 shadow-xs">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted">
                  <MonitorPlay className="size-5 text-link" />
                </span>
                <span className="min-w-0 flex-1">
                  <Link prefetch={false} href={hrefs.court(view, c.id)} className="block font-bold underline-offset-2 hover:underline">
                    {c.name}
                  </Link>
                  <span className="block truncate text-sm text-muted-foreground">
                    {m ? `${m.status === "live" ? "Now" : timeText(view, m)}: ${view.slotName(m, "a").name} vs ${view.slotName(m, "b").name}` : "No more matches"}
                  </span>
                </span>
                <Button asChild size="sm">
                  <a href={c.stream!} target="_blank" rel="noopener noreferrer">
                    Watch
                  </a>
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {matchStreams.length > 0 && (
        <section className="flex flex-col gap-2">
          <SectionLabel>Featured matches</SectionLabel>
          <ul className="flex flex-col gap-2">
            {matchStreams.map((m) => (
              <li key={m.id} className="flex items-center gap-3 rounded-xl border bg-card p-3 shadow-xs">
                <span className="min-w-0 flex-1 text-sm">
                  <strong>M{m.number}</strong> · {m.status === "live" ? "Now" : timeText(view, m)}
                  <span className="block truncate">
                    {view.slotName(m, "a").name} vs {view.slotName(m, "b").name}
                  </span>
                </span>
                <Button asChild size="sm">
                  <a href={m.stream!} target="_blank" rel="noopener noreferrer">
                    Watch
                  </a>
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
