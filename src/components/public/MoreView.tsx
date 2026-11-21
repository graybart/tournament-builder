"use client";

import Link from "next/link";
import { useLive } from "./LiveProvider";
import { Empty, base, hrefs, timeText } from "./bits";
import { ChevronRight, InfoIcon, LockIcon, TvIcon } from "./icons";

export function MoreView() {
  const { view, snap } = useLive();
  const streams = snap.courts.filter((c) => c.stream).length + snap.matches.filter((m) => m.stream).length;
  const items = [
    { href: `${base(view)}/about`, label: "About Event", sub: snap.tournament.venue || "Dates, location and info", icon: InfoIcon },
    ...(streams ? [{ href: `${base(view)}/streams`, label: "Online Streaming", sub: "Watch courts live", icon: TvIcon }] : []),
  ];
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-xl font-bold">More</h1>
      <ul className="overflow-hidden rounded-xl border border-navy/12 bg-white shadow-sm">
        {items.map((it) => (
          <li key={it.href} className="border-b border-navy/8 last:border-0">
            <Link prefetch={false} href={it.href} className="flex min-h-16 items-center gap-3 px-4 hover:bg-navy/[0.03]">
              <it.icon className="size-6 text-navy/70" />
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{it.label}</span>
                <span className="block truncate text-sm text-navy/65">{it.sub}</span>
              </span>
              <ChevronRight className="size-5 text-navy/45" />
            </Link>
          </li>
        ))}
      </ul>
      <Link href="/admin" prefetch={false} className="flex items-center gap-2 self-start text-sm text-navy/60 underline">
        <LockIcon className="size-4" /> Organizer sign in
      </Link>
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
              <a key={j} href={part} target="_blank" rel="noopener noreferrer" className="break-all font-semibold text-bright-blue underline">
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
      <div className="flex flex-col items-center gap-3 rounded-xl bg-navy px-6 py-8 text-center text-white">
        {t.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- organizer-supplied URL, any host
          <img src={t.logoUrl} alt={`${t.name} logo`} className="max-h-28 max-w-[70%] rounded-lg bg-white object-contain p-2" />
        ) : (
          <span aria-hidden className="flex size-16 items-center justify-center rounded-xl bg-gold text-3xl font-black text-navy">
            {t.name.slice(0, 1)}
          </span>
        )}
        <h1 className="text-2xl font-bold">{t.name}</h1>
        <p className="text-white/85">{dates}</p>
        {t.venue && (
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(t.venue)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-lightgold underline"
          >
            {t.venue}
          </a>
        )}
      </div>
      {t.about.trim() ? (
        <section className="rounded-xl border border-navy/12 bg-white p-4 shadow-sm">
          <RichText text={t.about} />
        </section>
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
      <h1 className="text-xl font-bold">Online Streaming</h1>
      {courts.length > 0 && (
        <ul className="flex flex-col gap-2">
          {courts.map((c) => {
            const { now, next } = view.nowAndNext(c.id);
            const m = now ?? next;
            return (
              <li key={c.id} className="flex items-center gap-3 rounded-xl border border-navy/12 bg-white p-3 shadow-sm">
                <TvIcon className="size-7 text-bright-blue" />
                <span className="min-w-0 flex-1">
                  <Link prefetch={false} href={hrefs.court(view, c.id)} className="block font-bold underline-offset-2 hover:underline">
                    {c.name}
                  </Link>
                  <span className="block truncate text-sm text-navy/70">
                    {m ? `${m.status === "live" ? "Now" : timeText(view, m)}: ${view.slotName(m, "a").name} vs ${view.slotName(m, "b").name}` : "No more matches"}
                  </span>
                </span>
                <a href={c.stream!} target="_blank" rel="noopener noreferrer" className="btn-primary btn-sm">
                  Watch
                </a>
              </li>
            );
          })}
        </ul>
      )}
      {matchStreams.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wide text-navy/65">Featured matches</h2>
          <ul className="flex flex-col gap-2">
            {matchStreams.map((m) => (
              <li key={m.id} className="flex items-center gap-3 rounded-xl border border-navy/12 bg-white p-3 shadow-sm">
                <span className="min-w-0 flex-1 text-sm">
                  <strong>M{m.number}</strong> · {m.status === "live" ? "Now" : timeText(view, m)}
                  <span className="block truncate">
                    {view.slotName(m, "a").name} vs {view.slotName(m, "b").name}
                  </span>
                </span>
                <a href={m.stream!} target="_blank" rel="noopener noreferrer" className="btn-primary btn-sm">
                  Watch
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
