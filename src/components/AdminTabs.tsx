"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarClock, ClipboardPen, Settings, Sparkles, Users, Workflow } from "lucide-react";
import { cn } from "@/lib/utils";

/** `advanced`: show the Advanced Features tab (stream links or live scoreboards are on). */
export function AdminTabs({ tid, advanced = false }: { tid: number; advanced?: boolean }) {
  const pathname = usePathname();
  const base = `/admin/t/${tid}`;
  const tabs = [
    { href: base, label: "Settings", icon: Settings, also: [] as string[] },
    { href: `${base}/teams`, label: "Teams", icon: Users, also: [] },
    { href: `${base}/format`, label: "Tournament Builder", icon: Workflow, also: [`${base}/pools`, `${base}/brackets`] },
    { href: `${base}/schedule`, label: "Schedule", icon: CalendarClock, also: [] },
    { href: `${base}/scores`, label: "Scores", icon: ClipboardPen, also: [`${base}/audit`] },
    ...(advanced ? [{ href: `${base}/advanced`, label: "Advanced Features", icon: Sparkles, also: [`${base}/boards`] }] : []),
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
