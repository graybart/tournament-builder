"use client";

import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";

/** A search box that hides list items (by their data-filter text) that don't match. */
export function MatchFilter({ children, count }: { children: React.ReactNode; count: number }) {
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(count);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const items = box.current?.querySelectorAll<HTMLElement>("[data-filter]") ?? [];
    const needle = q.trim().toLowerCase().replace(/^m(?=\d)/, "");
    let n = 0;
    items.forEach((el) => {
      const hit = !needle || (el.dataset.filter ?? "").includes(needle);
      el.hidden = !hit;
      if (hit) n++;
    });
    setShown(n);
  }, [q]);
  return (
    <div ref={box} className="flex flex-col gap-3">
      <label className="relative block">
        <span className="sr-only">Find a match</span>
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Match #, court or team" className="h-11 pl-9" inputMode="search" />
      </label>
      {children}
      {shown === 0 && <p className="text-center text-sm text-muted-foreground">No match matches “{q.trim()}”.</p>}
    </div>
  );
}
