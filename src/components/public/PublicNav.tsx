"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLive } from "./LiveProvider";
import { LiveStatus, StaleBanner } from "./StaleBanner";
import { GridIcon, LayersIcon, MoreIcon, StarIcon, TeamsIcon } from "./icons";

/** Navy header with the event name, plus the stale-data banner when needed. */
export function PublicHeader() {
  const { snap } = useLive();
  const t = snap.tournament;
  return (
    <header className="sticky top-0 z-40 bg-navy text-white shadow-md">
      <div className="mx-auto flex min-h-14 max-w-5xl items-center gap-3 px-4">
        {t.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- organizer-supplied URL, any host
          <img src={t.logoUrl} alt="" className="size-8 shrink-0 rounded bg-white object-contain p-0.5" />
        ) : (
          <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded bg-gold text-sm font-black text-navy">
            {t.name.slice(0, 1)}
          </span>
        )}
        <Link prefetch={false} href={`/${t.slug}/about`} className="min-w-0 flex-1 truncate text-base font-bold leading-tight">
          {t.name}
        </Link>
        <LiveStatus />
      </div>
      <StaleBanner />
    </header>
  );
}

/** Bottom tab bar, like Otto: Favorites / Teams / Divisions / Grid / More. */
export function TabBar() {
  const path = usePathname();
  const { snap } = useLive();
  const b = `/${snap.tournament.slug}`;
  const single = snap.divisions.length === 1 || !snap.tournament.multiDivision;
  const tabs = [
    { href: `${b}/favorites`, label: "Favorites", icon: StarIcon, match: ["/favorites"] },
    { href: `${b}/teams`, label: "Teams", icon: TeamsIcon, match: ["/teams"], home: true },
    {
      href: single && snap.divisions[0] ? `${b}/divisions/${snap.divisions[0].id}` : `${b}/divisions`,
      label: single ? "Schedule" : "Divisions",
      icon: LayersIcon,
      match: ["/divisions", "/pools", "/brackets"],
    },
    { href: `${b}/grid`, label: "Grid", icon: GridIcon, match: ["/grid", "/courts"] },
    { href: `${b}/more`, label: "More", icon: MoreIcon, match: ["/more", "/about", "/streams"] },
  ];
  const rest = path.slice(b.length);
  return (
    <nav
      aria-label="Sections"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-navy/15 bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_8px_rgba(5,30,57,0.08)]"
    >
      <ul className="mx-auto flex max-w-xl">
        {tabs.map((t) => {
          const active = t.match.some((m) => rest.startsWith(m)) || (t.home && (rest === "" || rest === "/"));
          const Icon = t.icon;
          return (
            <li key={t.label} className="flex-1">
              <Link
                prefetch={false}
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={
                  "flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold " +
                  (active ? "text-navy" : "text-navy/55 hover:text-navy")
                }
              >
                <span className={"flex h-7 w-12 items-center justify-center rounded-full " + (active ? "bg-lightgold/60" : "")}>
                  <Icon className="size-5" filled={t.label === "Favorites" && active} />
                </span>
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
