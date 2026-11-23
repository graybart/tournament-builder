"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarClock, ClipboardPen, History, LayoutGrid, ListOrdered, Network, Radio, Settings, Users, Workflow } from "lucide-react";
import { cn } from "@/lib/utils";

export function AdminTabs({ tid }: { tid: number }) {
  const pathname = usePathname();
  const base = `/admin/t/${tid}`;
  const tabs = [
    { href: base, label: "Settings", icon: Settings },
    { href: `${base}/teams`, label: "Teams", icon: Users },
    { href: `${base}/pools`, label: "Pools", icon: LayoutGrid },
    { href: `${base}/format`, label: "Format", icon: Workflow },
    { href: `${base}/schedule`, label: "Schedule", icon: CalendarClock },
    { href: `${base}/scores`, label: "Scores", icon: ClipboardPen },
    { href: `${base}/standings`, label: "Standings", icon: ListOrdered },
    { href: `${base}/brackets`, label: "Brackets", icon: Network },
    { href: `${base}/boards`, label: "Boards", icon: Radio },
    { href: `${base}/audit`, label: "Log", icon: History },
  ];
  return (
    <nav aria-label="Tournament sections" className="-mx-4 mb-4 overflow-x-auto px-4">
      <ul className="flex w-max min-w-full gap-1 rounded-lg bg-muted p-1">
        {tabs.map((t) => {
          const active = t.href === base ? pathname === base : pathname.startsWith(t.href);
          const Icon = t.icon;
          return (
            <li key={t.href} className="flex-1">
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-10 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-semibold whitespace-nowrap transition-colors",
                  active ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-4" />
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
