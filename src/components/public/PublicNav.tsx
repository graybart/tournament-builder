"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function PublicNav({ slug, name }: { slug: string; name: string }) {
  const path = usePathname();
  const b = `/${slug}`;
  const tabs = [
    { href: b, label: "Home" },
    { href: `${b}/teams`, label: "Teams" },
    { href: `${b}/pools`, label: "Pools" },
    { href: `${b}/courts`, label: "Courts" },
    { href: `${b}/brackets`, label: "Brackets" },
  ];
  return (
    <header className="bg-navy text-white">
      <div className="mx-auto max-w-3xl px-4 pt-3">
        <Link prefetch={false} href={b} className="block truncate text-lg font-bold">
          {name}
        </Link>
      </div>
      <nav aria-label="Sections" className="mx-auto max-w-3xl overflow-x-auto px-2">
        <ul className="flex">
          {tabs.map((t) => {
            const active = t.href === b ? path === b : path.startsWith(t.href);
            return (
              <li key={t.href} className="flex-1">
                <Link
                  prefetch={false}
                  href={t.href}
                  aria-current={active ? "page" : undefined}
                  className={
                    "flex min-h-12 items-center justify-center border-b-4 px-3 text-sm font-semibold " +
                    (active ? "border-gold text-white" : "border-transparent text-white/75 hover:text-white")
                  }
                >
                  {t.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </header>
  );
}
