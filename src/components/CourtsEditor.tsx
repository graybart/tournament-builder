"use client";

import { useState } from "react";
import { SubmitButton } from "./SubmitButton";

interface Row {
  key: string;
  id?: number;
  name: string;
  streamUrl: string;
}

/** Courts list with an optional live-stream link per court. Submits as JSON in `courtsJson`. */
export function CourtsEditor({
  tid,
  initial,
  action,
}: {
  tid: number;
  initial: { id: number; name: string; streamUrl: string | null }[];
  action: (fd: FormData) => Promise<void>;
}) {
  const [rows, setRows] = useState<Row[]>(
    initial.map((c) => ({ key: `c${c.id}`, id: c.id, name: c.name, streamUrl: c.streamUrl ?? "" })),
  );
  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setRows(next);
  };

  return (
    <form action={action} className="card flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Courts</h2>
      <input type="hidden" name="tid" value={tid} />
      <input type="hidden" name="courtsJson" value={JSON.stringify(rows.map(({ id, name, streamUrl }) => ({ id, name, streamUrl })))} />
      <p className="hint">Stream links are optional; when set, viewers see a stream button on that court’s matches.</p>
      <ol className="flex flex-col gap-3">
        {rows.map((r, i) => (
          <li key={r.key} className="grid grid-cols-[1fr_auto] gap-2 rounded-md border border-navy/15 p-2 sm:grid-cols-[10rem_1fr_auto]">
            <div className="field">
              <label className="text-sm" htmlFor={`cn-${r.key}`}>
                Court name
              </label>
              <input id={`cn-${r.key}`} value={r.name} onChange={(e) => set(i, { name: e.target.value })} required />
            </div>
            <div className="field col-span-2 sm:col-span-1 sm:col-start-2 sm:row-start-1">
              <label className="text-sm" htmlFor={`cs-${r.key}`}>
                Stream link (optional)
              </label>
              <input
                id={`cs-${r.key}`}
                type="url"
                inputMode="url"
                placeholder="https://"
                value={r.streamUrl}
                onChange={(e) => set(i, { streamUrl: e.target.value })}
              />
            </div>
            <div className="col-start-2 row-start-1 flex items-end gap-1 sm:col-start-3">
              <button type="button" className="btn-secondary btn-sm" aria-label={`Move ${r.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                ↑
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm"
                aria-label={`Move ${r.name} down`}
                disabled={i === rows.length - 1}
                onClick={() => move(i, 1)}
              >
                ↓
              </button>
              <button
                type="button"
                className="btn-danger btn-sm"
                aria-label={`Remove ${r.name}`}
                disabled={rows.length === 1}
                onClick={() => setRows(rows.filter((_, k) => k !== i))}
              >
                ✕
              </button>
            </div>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="btn-secondary"
        onClick={() => setRows([...rows, { key: `n${Date.now()}`, name: `Court ${rows.length + 1}`, streamUrl: "" }])}
      >
        + Add court
      </button>
      <span className="hint">Removing a court leaves its matches without a court until you move them.</span>
      <SubmitButton>Save courts</SubmitButton>
    </form>
  );
}
