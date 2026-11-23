"use client";

import { useState, useTransition } from "react";
import { setPoolOverrideAction } from "../../scores/actions";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, ListOrdered, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Reorder a pool's finishing order by hand, or clear the manual order. */
export function OverrideEditor({
  tid,
  poolId,
  poolName,
  teams,
  overridden,
}: {
  tid: number;
  poolId: number;
  poolName: string;
  teams: { id: number; name: string }[];
  overridden: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [order, setOrder] = useState(teams);
  const [pending, start] = useTransition();

  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setOrder(next);
  };
  const save = (ids: number[] | null) =>
    start(async () => {
      const res = await setPoolOverrideAction(tid, poolId, ids);
      if (res.ok) toast.success(ids ? "Manual order saved." : "Back to computed standings.");
      else toast.error(res.message);
      if (res.ok) setOpen(false);
    });

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {!open && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setOrder(teams);
              setOpen(true);
            }}
          >
            <ListOrdered /> Set order by hand
          </Button>
        )}
        {overridden && !open && (
          <Button variant="outline-destructive" size="sm" disabled={pending} onClick={() => save(null)}>
            Clear manual order
          </Button>
        )}
      </div>
      {open && (
        <div className="flex flex-col gap-2 rounded-lg border-2 border-ring/60 p-3">
          <p className="text-sm text-muted-foreground">Use the arrows to put {poolName} in finishing order, then save.</p>
          <ol className="flex flex-col gap-1.5">
            {order.map((t, i) => (
              <li key={t.id} className="flex items-center gap-2 rounded-md border bg-card px-2">
                <span className="w-6 font-bold tabular-nums">{i + 1}</span>
                <span className="flex-1 font-medium">{t.name}</span>
                <Button variant="ghost" size="icon-sm" aria-label={`Move ${t.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={`Move ${t.name} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)}>
                  <ArrowDown />
                </Button>
              </li>
            ))}
          </ol>
          <div className="flex gap-2">
            <Button className="flex-1" disabled={pending} onClick={() => save(order.map((t) => t.id))}>
              {pending && <Loader2 className="animate-spin" />}
              {pending ? "Saving…" : "Save order"}
            </Button>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
