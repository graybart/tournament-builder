"use client";

import { usePathname } from "next/navigation";
import { useTransition } from "react";
import { chooseDivision } from "@/app/admin/actions";

/** Chips to pick the division the admin tabs work on. Only shown for multi-division tournaments. */
export function DivisionSwitcher({
  tid,
  divisions,
  currentId,
}: {
  tid: number;
  divisions: { id: number; label: string; teams: number }[];
  currentId: number | null;
}) {
  const path = usePathname();
  const [pending, start] = useTransition();
  return (
    <div role="group" aria-label="Division" className={"-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 " + (pending ? "opacity-60" : "")}>
      <span className="self-center text-sm font-semibold text-navy/70">Division:</span>
      {divisions.map((d) => (
        <button
          key={d.id}
          type="button"
          aria-pressed={d.id === currentId}
          onClick={() =>
            start(async () => {
              const fd = new FormData();
              fd.set("tid", String(tid));
              fd.set("div", String(d.id));
              fd.set("back", path);
              await chooseDivision(fd);
            })
          }
          className={
            "flex min-h-9 shrink-0 items-center gap-1 rounded-full px-3.5 text-sm font-bold whitespace-nowrap transition-colors " +
            (d.id === currentId ? "bg-navy text-white" : "border border-navy/20 bg-white text-navy hover:border-navy/50")
          }
        >
          {d.label} <span className={d.id === currentId ? "text-white/70" : "text-navy/50"}>· {d.teams}</span>
        </button>
      ))}
    </div>
  );
}
