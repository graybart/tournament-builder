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
    <nav aria-label="Tournament sections" className="-mx-4 mb-6 overflow-x-auto border-b-2 border-navy/10 px-4">
      <ul className="flex gap-1">
        {tabs.map((t) => {
          const active = t.href === base ? pathname === base : pathname.startsWith(t.href);
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={
                  "inline-flex min-h-12 items-center border-b-4 px-4 font-semibold " +
                  (active ? "border-gold text-navy" : "border-transparent text-navy/70 hover:text-navy")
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
