"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/** Secondary tabs inside a main admin tab (e.g. Scores → Matches / Log). */
export function SubNav({ items }: { items: { href: string; label: string; icon?: React.ReactNode }[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Section" className="mb-4 flex gap-4 border-b">
      {items.map((i) => {
        const active = pathname === i.href || pathname.startsWith(i.href + "/");
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px flex h-10 items-center gap-1.5 border-b-2 px-1 text-sm font-semibold transition-colors [&_svg]:size-4",
              active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {i.icon}
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
