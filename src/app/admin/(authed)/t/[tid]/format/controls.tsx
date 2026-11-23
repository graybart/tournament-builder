"use client";

// Small editing controls for the format builder.
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { srcKey, type Src, type SrcOption, type WaveRef } from "@/engine/plan";
import { TIEBREAKER_LABELS, type MatchFormat, type TiebreakerKey } from "@/engine/types";
import { describeFormat } from "@/lib/formats";

export interface Ctx {
  courts: { id: number; name: string }[];
  options: SrcOption[];
}

export function Labeled({ label, htmlFor, children, className, hint }: { label: string; htmlFor?: string; children: React.ReactNode; className?: string; hint?: string }) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <Label htmlFor={htmlFor} className="text-xs font-semibold text-muted-foreground">
        {label}
      </Label>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

/** A grouped select of team sources. */
export function SourceSelect<T extends WaveRef = Src>({
  value,
  options,
  onChange,
  id,
  allowNone,
  noneLabel = "—",
  className,
}: {
  value: T | null;
  options: { src: T; label: string; group: string }[];
  onChange: (s: T | null) => void;
  id?: string;
  allowNone?: boolean;
  noneLabel?: string;
  className?: string;
}) {
  const groups = useMemo(() => [...new Set(options.map((o) => o.group))], [options]);
  const v = value ? srcKey(value) : "";
  const known = !value || options.some((o) => srcKey(o.src) === v);
  return (
    <NativeSelect
      id={id}
      value={v}
      onChange={(e) => {
        const o = options.find((x) => srcKey(x.src) === e.target.value);
        onChange(o ? o.src : null);
      }}
      wrapperClassName={cn("min-w-0 flex-1", className)}
      className="h-9 text-sm"
    >
      {(allowNone || !value) && <NativeSelectOption value="">{noneLabel}</NativeSelectOption>}
      {!known && <NativeSelectOption value={v}>(missing source)</NativeSelectOption>}
      {groups.map((g) => (
        <optgroup key={g} label={g}>
          {options
            .filter((o) => o.group === g)
            .map((o) => (
              <NativeSelectOption key={srcKey(o.src)} value={srcKey(o.src)}>
                {o.label}
              </NativeSelectOption>
            ))}
        </optgroup>
      ))}
    </NativeSelect>
  );
}

/** Ordered team slots with per-slot sources and a "fill" helper. */
export function SlotList({
  slots,
  onChange,
  options,
  noun = "Line",
  idPrefix,
  min = 2,
}: {
  slots: Src[];
  onChange: (next: Src[]) => void;
  options: SrcOption[];
  noun?: string;
  idPrefix: string;
  min?: number;
}) {
  const [fillFrom, setFillFrom] = useState<string>("");
  const [fillCount, setFillCount] = useState<number>(slots.length || 8);
  const [fillAt, setFillAt] = useState(1);
  const fill = () => {
    const start = options.findIndex((o) => srcKey(o.src) === fillFrom);
    if (start < 0) return;
    const group = options[start]!.group;
    const run = options.slice(start).filter((o) => o.group === group).slice(0, fillCount).map((o) => o.src);
    const next = slots.slice();
    run.forEach((s, i) => (next[fillAt - 1 + i] = s));
    onChange(next.map((s) => s ?? run[0]!));
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2 rounded-md border border-dashed p-2">
        <Labeled label="Fill" htmlFor={`${idPrefix}-fillcount`} className="w-16">
          <Input id={`${idPrefix}-fillcount`} type="number" min={1} max={64} value={fillCount} onChange={(e) => setFillCount(Math.max(1, Number(e.target.value) || 1))} className="h-9" />
        </Labeled>
        <Labeled label={`${noun}s starting at`} htmlFor={`${idPrefix}-fillat`} className="w-24">
          <Input id={`${idPrefix}-fillat`} type="number" min={1} max={64} value={fillAt} onChange={(e) => setFillAt(Math.max(1, Number(e.target.value) || 1))} className="h-9" />
        </Labeled>
        <Labeled label="with, in order, from" className="min-w-48 flex-1">
          <SourceSelect value={options.find((o) => srcKey(o.src) === fillFrom)?.src ?? null} options={options} onChange={(s) => setFillFrom(s ? srcKey(s) : "")} noneLabel="Pick the first one…" />
        </Labeled>
        <Button type="button" variant="outline" size="sm" className="h-9" disabled={!fillFrom} onClick={fill}>
          Fill
        </Button>
      </div>
      <ol className="flex flex-col gap-1.5">
        {slots.map((s, i) => (
          <li key={i} className="flex items-center gap-2">
            <Label htmlFor={`${idPrefix}-${i}`} className="w-16 shrink-0 text-xs text-muted-foreground">
              {noun} {i + 1}
            </Label>
            <SourceSelect id={`${idPrefix}-${i}`} value={s} options={options} onChange={(v) => v && onChange(slots.map((x, k) => (k === i ? v : x)))} />
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${noun.toLowerCase()} ${i + 1}`} disabled={slots.length <= min} onClick={() => onChange(slots.filter((_, k) => k !== i))}>
              <X />
            </Button>
          </li>
        ))}
      </ol>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => {
          const used = new Set(slots.map(srcKey));
          const next = options.find((o) => !used.has(srcKey(o.src)));
          if (next) onChange([...slots, next.src]);
        }}
      >
        <Plus /> Add {noun.toLowerCase()}
      </Button>
    </div>
  );
}

/** Pick courts in order (click order = match order). */
export function CourtOrder({ value, courts, onChange, max }: { value: number[]; courts: { id: number; name: string }[]; onChange: (v: number[]) => void; max?: number }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {courts.map((c) => {
        const i = value.indexOf(c.id);
        return (
          <button
            key={c.id}
            type="button"
            aria-pressed={i >= 0}
            onClick={() => (i >= 0 ? onChange(value.filter((x) => x !== c.id)) : (!max || value.length < max) && onChange([...value, c.id]))}
            className={cn(
              "flex h-9 items-center gap-1.5 rounded-md border px-2.5 text-sm font-medium transition-colors",
              i >= 0 ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent",
            )}
          >
            {i >= 0 && <span className="grid size-5 place-items-center rounded-full bg-primary-foreground text-xs font-bold text-primary">{i + 1}</span>}
            {c.name}
          </button>
        );
      })}
    </div>
  );
}

/** Edit a match format. */
export function FormatEditor({ value, onChange, idPrefix }: { value: MatchFormat; onChange: (f: MatchFormat) => void; idPrefix: string }) {
  const [targets, setTargets] = useState(value.targets.join("/"));
  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Labeled label="Play" htmlFor={`${idPrefix}-mode`}>
          <NativeSelect id={`${idPrefix}-mode`} value={value.mode} onChange={(e) => onChange({ ...value, mode: e.target.value as MatchFormat["mode"] })} className="h-9 text-sm">
            <NativeSelectOption value="best_of">Best of</NativeSelectOption>
            <NativeSelectOption value="fixed_sets">Every set</NativeSelectOption>
          </NativeSelect>
        </Labeled>
        <Labeled label="Sets" htmlFor={`${idPrefix}-sets`}>
          <Input id={`${idPrefix}-sets`} type="number" min={1} max={7} value={value.sets} onChange={(e) => onChange({ ...value, sets: Math.max(1, Number(e.target.value) || 1) })} className="h-9" />
        </Labeled>
        <Labeled label="Points (per set)" htmlFor={`${idPrefix}-targets`}>
          <Input
            id={`${idPrefix}-targets`}
            value={targets}
            onChange={(e) => {
              setTargets(e.target.value);
              const t = e.target.value.split(/[\/, ]+/).map(Number).filter((n) => n > 0 && n < 100);
              if (t.length) onChange({ ...value, targets: t });
            }}
            className="h-9"
          />
        </Labeled>
        <Labeled label="Sets start at" htmlFor={`${idPrefix}-start`}>
          <Input id={`${idPrefix}-start`} type="number" min={0} max={20} value={value.startAt ?? 0} onChange={(e) => onChange({ ...value, startAt: Number(e.target.value) || undefined })} className="h-9" />
        </Labeled>
        <Labeled label="Cap (0 = none)" htmlFor={`${idPrefix}-cap`}>
          <Input id={`${idPrefix}-cap`} type="number" min={0} max={99} value={value.cap ?? 0} onChange={(e) => onChange({ ...value, cap: Number(e.target.value) || null })} className="h-9" />
        </Labeled>
      </div>
      <span className="text-xs text-muted-foreground">{describeFormat(value)}</span>
    </div>
  );
}

const ALL_TB = Object.keys(TIEBREAKER_LABELS) as TiebreakerKey[];

/** Ordered tiebreakers: chips with move/remove, and a picker to add. */
export function TiebreakerEditor({ value, onChange, id }: { value: TiebreakerKey[]; onChange: (v: TiebreakerKey[]) => void; id: string }) {
  const rest = ALL_TB.filter((k) => !value.includes(k));
  return (
    <div className="flex flex-col gap-1.5">
      <ol className="flex flex-wrap gap-1.5">
        {value.map((k, i) => (
          <li key={k} className="flex h-8 items-center gap-1 rounded-md border bg-card pr-1 pl-2 text-sm">
            <span className="text-xs text-muted-foreground">{i + 1}.</span> {TIEBREAKER_LABELS[k]}
            <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move ${TIEBREAKER_LABELS[k]} earlier`} disabled={i === 0} onClick={() => onChange(swap(value, i, i - 1))}>
              <ArrowUp />
            </Button>
            <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move ${TIEBREAKER_LABELS[k]} later`} disabled={i === value.length - 1} onClick={() => onChange(swap(value, i, i + 1))}>
              <ArrowDown />
            </Button>
            <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove ${TIEBREAKER_LABELS[k]}`} onClick={() => onChange(value.filter((x) => x !== k))}>
              <X />
            </Button>
          </li>
        ))}
      </ol>
      {rest.length > 0 && (
        <NativeSelect id={id} aria-label="Add a tiebreaker" value="" onChange={(e) => e.target.value && onChange([...value, e.target.value as TiebreakerKey])} wrapperClassName="w-56" className="h-9 text-sm">
          <NativeSelectOption value="">Add a tiebreaker…</NativeSelectOption>
          {rest.map((k) => (
            <NativeSelectOption key={k} value={k}>
              {TIEBREAKER_LABELS[k]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )}
    </div>
  );
}

function swap<T>(xs: T[], i: number, j: number): T[] {
  const a = xs.slice();
  [a[i], a[j]] = [a[j]!, a[i]!];
  return a;
}

/** Expected minutes per match; empty = inherit (shown as the placeholder). */
export function MinutesInput({
  id,
  value,
  onChange,
  inherit,
  className,
  label = "Minutes per match",
}: {
  id: string;
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  /** What an empty field means, e.g. "site default" or "45 (stage)". */
  inherit: string;
  className?: string;
  label?: string;
}) {
  return (
    <Labeled label={label} htmlFor={id} className={cn("w-36", className)}>
      <Input
        id={id}
        type="number"
        min={5}
        max={600}
        inputMode="numeric"
        value={value ?? ""}
        placeholder={inherit}
        onChange={(e) => onChange(e.target.value ? Math.max(1, Number(e.target.value)) : null)}
        className="h-9"
      />
    </Labeled>
  );
}
