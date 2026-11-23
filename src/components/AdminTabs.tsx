"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarClock, ClipboardPen, Radio, Settings, Users, Workflow } from "lucide-react";
import { cn } from "@/lib/utils";

export function AdminTabs({ tid }: { tid: number }) {
  const pathname = usePathname();
  const base = `/admin/t/${tid}`;
  const tabs = [
    { href: base, label: "Settings", icon: Settings, also: [] as string[] },
    { href: `${base}/teams`, label: "Teams", icon: Users, also: [] },
    { href: `${base}/format`, label: "Tournament Preferences", icon: Workflow, also: [`${base}/pools`, `${base}/brackets`] },
    { href: `${base}/schedule`, label: "Schedule", icon: CalendarClock, also: [] },
    { href: `${base}/scores`, label: "Scores", icon: ClipboardPen, also: [`${base}/audit`] },
    { href: `${base}/boards`, label: "Boards", icon: Radio, also: [] },
  ];
  return (
    <nav aria-label="Tournament sections" className="-mx-4 mb-4 overflow-x-auto px-4">
      <ul className="flex w-max min-w-full gap-1 rounded-lg bg-muted p-1">
        {tabs.map((t) => {
          const active = t.href === base ? pathname === base : [t.href, ...t.also].some((h) => pathname.startsWith(h));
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
