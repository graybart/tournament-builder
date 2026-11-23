"use client";

import { usePathname } from "next/navigation";
import { useTransition } from "react";
import { chooseDivision } from "@/app/admin/actions";
import { cn } from "@/lib/utils";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

/** Pick the division the admin tabs work on. Only shown for multi-division tournaments. */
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
    <div className={cn("-mx-4 mb-4 flex items-center gap-2 overflow-x-auto px-4 pb-1", pending && "opacity-60")}>
      <span className="text-sm font-semibold text-muted-foreground">Division</span>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        aria-label="Division"
        value={currentId ? String(currentId) : ""}
        onValueChange={(v) => {
          if (!v) return;
          start(async () => {
            const fd = new FormData();
            fd.set("tid", String(tid));
            fd.set("div", v);
            fd.set("back", path);
            await chooseDivision(fd);
          });
        }}
      >
        {divisions.map((d) => (
          <ToggleGroupItem key={d.id} value={String(d.id)} className="px-3.5">
            {d.label} <span className="opacity-60">· {d.teams}</span>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}
