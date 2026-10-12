"use client";

import { useState, useTransition } from "react";
import { setPoolOverrideAction } from "../scores/actions";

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
  const [msg, setMsg] = useState<string | null>(null);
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
      setMsg(res.ok ? (ids ? "Manual order saved." : "Back to computed standings.") : res.message);
      if (res.ok) setOpen(false);
    });

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {!open && (
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => {
              setOrder(teams);
              setOpen(true);
            }}
          >
            Set order by hand
          </button>
        )}
        {overridden && !open && (
          <button type="button" className="btn-danger btn-sm" disabled={pending} onClick={() => save(null)}>
            Clear manual order
          </button>
        )}
      </div>
      {open && (
        <div className="flex flex-col gap-2 rounded-md border-2 border-bright-blue p-3">
          <p className="text-sm">Use the arrows to put {poolName} in finishing order, then save.</p>
          <ol className="flex flex-col gap-2">
            {order.map((t, i) => (
              <li key={t.id} className="flex items-center gap-2">
                <span className="w-6 font-bold tabular-nums">{i + 1}</span>
                <span className="flex-1 font-medium">{t.name}</span>
                <button type="button" className="btn-secondary btn-sm" aria-label={`Move ${t.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                  ↑
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  aria-label={`Move ${t.name} down`}
                  disabled={i === order.length - 1}
                  onClick={() => move(i, 1)}
                >
                  ↓
                </button>
              </li>
            ))}
          </ol>
          <div className="flex gap-2">
            <button type="button" className="btn-primary flex-1" disabled={pending} onClick={() => save(order.map((t) => t.id))}>
              {pending ? "Saving…" : "Save order"}
            </button>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {msg && (
        <p role="status" className="text-sm font-medium text-lawn">
          {msg}
        </p>
      )}
    </div>
  );
}
