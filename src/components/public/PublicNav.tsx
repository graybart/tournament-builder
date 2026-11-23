"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Ellipsis, Layers, LayoutGrid, Star, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLive } from "./LiveProvider";
import { LiveStatus, StaleBanner } from "./StaleBanner";

/** Navy header with the event name, plus the stale-data banner when needed. */
export function PublicHeader() {
  const { snap } = useLive();
  const t = snap.tournament;
  return (
    <header className="sticky top-0 z-40 bg-header text-header-foreground shadow-md">
      <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4">
        {t.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- organizer-supplied URL, any host
          <img src={t.logoUrl} alt="" className="size-8 shrink-0 rounded-md bg-white object-contain p-0.5" />
        ) : (
          <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-md bg-gold text-sm font-black text-[#051e39]">
            {t.name.slice(0, 1)}
          </span>
        )}
        <Link prefetch={false} href={`/${t.slug}/about`} className="min-w-0 flex-1 truncate text-base leading-tight font-bold">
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
    { href: `${b}/favorites`, label: "Favorites", icon: Star, match: ["/favorites"] },
    { href: `${b}/teams`, label: "Teams", icon: Users, match: ["/teams"], home: true },
    {
      href: single && snap.divisions[0] ? `${b}/divisions/${snap.divisions[0].id}` : `${b}/divisions`,
      label: single ? "Schedule" : "Divisions",
      icon: Layers,
      match: ["/divisions", "/pools", "/brackets"],
    },
    { href: `${b}/grid`, label: "Grid", icon: LayoutGrid, match: ["/grid", "/courts"] },
    { href: `${b}/more`, label: "More", icon: Ellipsis, match: ["/more", "/about", "/streams"] },
  ];
  const rest = path.slice(b.length);
  return (
    <nav aria-label="Sections" className="fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgb(0_0_0/0.06)] backdrop-blur">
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
                className={cn(
                  "flex h-15 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors",
                  active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span className={cn("flex h-7 w-14 items-center justify-center rounded-full transition-colors", active && "bg-gold-soft")}>
                  <Icon className="size-5" fill={t.label === "Favorites" && active ? "currentColor" : "none"} />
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
