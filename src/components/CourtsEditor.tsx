"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Section } from "@/components/admin/bits";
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
  const [rows, setRows] = useState<Row[]>(initial.map((c) => ({ key: `c${c.id}`, id: c.id, name: c.name, streamUrl: c.streamUrl ?? "" })));
  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setRows(next);
  };

  return (
    <form action={action}>
      <Section title="Courts" description="Stream links are optional; when set, viewers see a stream button on that court’s matches.">
        <input type="hidden" name="tid" value={tid} />
        <input type="hidden" name="courtsJson" value={JSON.stringify(rows.map(({ id, name, streamUrl }) => ({ id, name, streamUrl })))} />
        <ol className="flex flex-col gap-2">
          {rows.map((r, i) => (
            <li key={r.key} className="grid grid-cols-[1fr_auto] gap-2 rounded-lg border p-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
              <Field className="gap-1.5">
                <FieldLabel htmlFor={`cn-${r.key}`}>Court name</FieldLabel>
                <Input id={`cn-${r.key}`} value={r.name} onChange={(e) => set(i, { name: e.target.value })} required />
              </Field>
              <Field className="col-span-2 gap-1.5 sm:col-span-1 sm:col-start-2 sm:row-start-1">
                <FieldLabel htmlFor={`cs-${r.key}`}>Stream link (optional)</FieldLabel>
                <Input id={`cs-${r.key}`} type="url" inputMode="url" placeholder="https://" value={r.streamUrl} onChange={(e) => set(i, { streamUrl: e.target.value })} />
              </Field>
              <div className="col-start-2 row-start-1 flex items-end gap-0.5 sm:col-start-3">
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${r.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp />
                </Button>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${r.name} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                  <ArrowDown />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="text-destructive hover:text-destructive"
                  aria-label={`Remove ${r.name}`}
                  disabled={rows.length === 1}
                  onClick={() => setRows(rows.filter((_, k) => k !== i))}
                >
                  <Trash2 />
                </Button>
              </div>
            </li>
          ))}
        </ol>
        <Button type="button" variant="outline" onClick={() => setRows([...rows, { key: `n${Date.now()}`, name: `Court ${rows.length + 1}`, streamUrl: "" }])}>
          <Plus /> Add court
        </Button>
        <p className="text-sm text-muted-foreground">Removing a court leaves its matches without a court until you move them.</p>
        <SubmitButton className="self-start">Save courts</SubmitButton>
      </Section>
    </form>
  );
}
