"use client";
import { useState } from "react";
import { TIEBREAKER_LABELS, type TiebreakerKey } from "@/engine/types";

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
    <fieldset>
      <legend className="mb-1 font-medium">Tiebreakers (in order)</legend>
      <p className="hint mb-2">
        Head-to-head only applies when exactly two teams are still tied. Ties among 3+ teams use the next criterion.
      </p>
      <input type="hidden" name={name} value={active.join(",")} />
      <ol className="flex flex-col gap-2">
        {order.map((k, i) => (
          <li key={k} className="flex items-center gap-2 rounded-md border border-navy/15 bg-white px-2">
            <label className="flex min-h-12 flex-1 items-center gap-3">
              <input
                type="checkbox"
                className="size-5"
                checked={on.has(k)}
                onChange={(e) => {
                  const next = new Set(on);
                  if (e.target.checked) next.add(k);
                  else next.delete(k);
                  setOn(next);
                }}
              />
              <span className={on.has(k) ? "" : "text-navy/50 line-through"}>
                {on.has(k) ? `${active.indexOf(k) + 1}. ` : ""}
                {TIEBREAKER_LABELS[k]}
              </span>
            </label>
            <button type="button" className="btn-secondary btn-sm" onClick={() => move(i, -1)} aria-label={`Move ${TIEBREAKER_LABELS[k]} up`} disabled={i === 0}>
              ↑
            </button>
            <button type="button" className="btn-secondary btn-sm" onClick={() => move(i, 1)} aria-label={`Move ${TIEBREAKER_LABELS[k]} down`} disabled={i === order.length - 1}>
              ↓
            </button>
          </li>
        ))}
      </ol>
    </fieldset>
  );
}
