"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function AdminTabs({ tid }: { tid: number }) {
  const pathname = usePathname();
  const base = `/admin/t/${tid}`;
  const tabs = [
    { href: base, label: "Settings" },
    { href: `${base}/teams`, label: "Teams" },
    { href: `${base}/pools`, label: "Pools" },
    { href: `${base}/schedule`, label: "Schedule" },
    { href: `${base}/scores`, label: "Scores" },
    { href: `${base}/standings`, label: "Standings" },
    { href: `${base}/brackets`, label: "Brackets" },
    { href: `${base}/audit`, label: "Log" },
  ];
  return (
    <nav aria-label="Tournament sections" className="-mx-4 mb-4 overflow-x-auto px-4">
      <ul className="flex w-max min-w-full gap-1 rounded-lg bg-navy/8 p-1">
        {tabs.map((t) => {
          const active = t.href === base ? pathname === base : pathname.startsWith(t.href);
          return (
            <li key={t.href} className="flex-1">
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={
                  "flex min-h-10 items-center justify-center rounded-md px-3.5 text-sm font-semibold whitespace-nowrap transition-colors " +
                  (active ? "bg-white text-navy shadow-sm" : "text-navy/65 hover:text-navy")
                }
              >
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
