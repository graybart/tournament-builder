"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { TIEBREAKER_LABELS, type TiebreakerKey } from "@/engine/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldDescription, FieldLegend, FieldSet } from "@/components/ui/field";
import { Label } from "@/components/ui/label";

const ALL = Object.keys(TIEBREAKER_LABELS) as TiebreakerKey[];

/** Ordered list of tiebreakers with move up/down and include/exclude. Submits as a CSV hidden field. */
export function TiebreakerEditor({ name, initial }: { name: string; initial: TiebreakerKey[] }) {
  const [order, setOrder] = useState<TiebreakerKey[]>([...initial, ...ALL.filter((k) => !initial.includes(k))]);
  const [on, setOn] = useState<Set<TiebreakerKey>>(new Set(initial));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setOrder(next);
  };
  const active = order.filter((k) => on.has(k));

  return (
    <FieldSet className="gap-2">
      <FieldLegend className="mb-0 text-sm">Tiebreakers (in order)</FieldLegend>
      <FieldDescription>Head-to-head only applies when exactly two teams are still tied. Ties among 3+ teams use the next criterion.</FieldDescription>
      <input type="hidden" name={name} value={active.join(",")} />
      <ol className="flex flex-col gap-1.5">
        {order.map((k, i) => (
          <li key={k} className={cn("flex items-center gap-2 rounded-lg border bg-card px-3", on.has(k) && "border-primary/30")}>
            <Label className="flex min-h-11 flex-1 items-center gap-3 font-medium">
              <Checkbox
                checked={on.has(k)}
                onCheckedChange={(c) => {
                  const next = new Set(on);
                  if (c === true) next.add(k);
                  else next.delete(k);
                  setOn(next);
                }}
              />
              <span className={cn(!on.has(k) && "text-muted-foreground line-through")}>
                {on.has(k) ? <span className="mr-1 text-muted-foreground tabular-nums">{active.indexOf(k) + 1}.</span> : null}
                {TIEBREAKER_LABELS[k]}
              </span>
            </Label>
            <Button type="button" variant="ghost" size="icon-sm" onClick={() => move(i, -1)} aria-label={`Move ${TIEBREAKER_LABELS[k]} up`} disabled={i === 0}>
              <ArrowUp />
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" onClick={() => move(i, 1)} aria-label={`Move ${TIEBREAKER_LABELS[k]} down`} disabled={i === order.length - 1}>
              <ArrowDown />
            </Button>
          </li>
        ))}
      </ol>
    </FieldSet>
  );
}
