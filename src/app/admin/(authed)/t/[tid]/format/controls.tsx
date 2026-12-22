"use client";

// Small editing controls for the format builder.
import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronsUpDown,
  Plus,
  Search,
  X,
} from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { srcKey, type Src, type SrcOption, type WaveRef } from "@/engine/plan";
import {
  TIEBREAKER_LABELS,
  type MatchFormat,
  type TiebreakerKey,
} from "@/engine/types";
import { describeFormat } from "@/lib/formats";

export interface Ctx {
  courts: { id: number; name: string }[];
  options: SrcOption[];
}

export function Labeled({
  label,
  htmlFor,
  children,
  className,
  hint,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
  className?: string;
  hint?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <Label
        htmlFor={htmlFor}
        className="text-xs font-semibold text-muted-foreground"
      >
        {label}
      </Label>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

/**
 * A searchable, grouped picker of team sources (seeds, pool places, Swiss ranks, results, teams).
 * Type to filter; Enter picks the first match.
 */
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
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const v = value ? srcKey(value) : "";
  const current = options.find((o) => srcKey(o.src) === v);
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return options.filter((o) =>
      words.every((w) => `${o.label} ${o.group}`.toLowerCase().includes(w)),
    );
  }, [options, q]);
  const groups = useMemo(
    () => [...new Set(shown.map((o) => o.group))],
    [shown],
  );
  const pick = (s: T | null) => {
    onChange(s);
    setOpen(false);
    setQ("");
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          className={cn(
            "flex h-9 min-w-0 flex-1 items-center justify-between gap-2 rounded-md border bg-transparent px-3 text-left text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30",
            !current && "text-muted-foreground",
            className,
          )}
        >
          <span className="truncate">
            {current ? current.label : value ? "(missing source)" : noneLabel}
          </span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(22rem,calc(100vw-2rem))]">
        <div className="flex items-center gap-2 border-b px-3">
          <Search className="size-4 shrink-0 opacity-50" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && shown[0]) {
                e.preventDefault();
                pick(shown[0].src);
              }
            }}
            placeholder="Search: seed 5, pool A, swiss, QF2…"
            aria-label="Search sources"
            className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div className="max-h-80 overflow-y-auto p-1" role="listbox">
          {allowNone && !q && (
            <button
              type="button"
              role="option"
              aria-selected={!value}
              onClick={() => pick(null)}
              className="flex w-full rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent"
            >
              {noneLabel}
            </button>
          )}
          {groups.length === 0 && (
            <p className="px-2 py-3 text-center text-sm text-muted-foreground">
              Nothing matches.
            </p>
          )}
          {groups.map((g) => (
            <div key={g} role="group" aria-label={g}>
              <p className="px-2 pt-2 pb-1 text-xs font-semibold text-muted-foreground">
                {g}
              </p>
              {shown
                .filter((o) => o.group === g)
                .map((o) => {
                  const k = srcKey(o.src);
                  return (
                    <button
                      key={k}
                      type="button"
                      role="option"
                      aria-selected={k === v}
                      onClick={() => pick(o.src)}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent",
                        k === v && "bg-accent font-semibold",
                      )}
                    >
                      <Check
                        className={cn(
                          "size-3.5 shrink-0",
                          k === v ? "opacity-100" : "opacity-0",
                        )}
                      />
                      {o.label}
                    </button>
                  );
                })}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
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
  /** Replace the whole list with N sources in order, starting from the chosen one. */
  const fill = () => {
    const start = options.findIndex((o) => srcKey(o.src) === fillFrom);
    if (start < 0) return;
    const group = options[start]!.group;
    const run = options
      .slice(start)
      .filter((o) => o.group === group)
      .slice(0, fillCount)
      .map((o) => o.src);
    if (run.length) onChange(run);
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2 rounded-md border border-dashed p-2">
        <Labeled
          label={`Set the list to`}
          htmlFor={`${idPrefix}-fillcount`}
          className="w-24"
        >
          <Input
            id={`${idPrefix}-fillcount`}
            type="number"
            min={1}
            max={64}
            value={fillCount}
            onChange={(e) =>
              setFillCount(Math.max(1, Number(e.target.value) || 1))
            }
            className="h-9"
          />
        </Labeled>
        <Labeled
          label={`${noun.toLowerCase()}s, in order, starting from`}
          className="min-w-48 flex-1"
        >
          <SourceSelect
            value={options.find((o) => srcKey(o.src) === fillFrom)?.src ?? null}
            options={options}
            onChange={(s) => setFillFrom(s ? srcKey(s) : "")}
            noneLabel="Pick the first one…"
          />
        </Labeled>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9"
          disabled={!fillFrom}
          onClick={() => {
            if (
              slots.length &&
              !window.confirm(
                `Replace all ${slots.length} ${noun.toLowerCase()}s with ${fillCount}?`,
              )
            )
              return;
            fill();
          }}
        >
          Fill
        </Button>
      </div>
      <ol className="flex flex-col gap-1.5">
        {slots.map((s, i) => (
          <li key={i} className="flex items-center gap-2">
            <Label
              htmlFor={`${idPrefix}-${i}`}
              className="w-16 shrink-0 text-xs text-muted-foreground"
            >
              {noun} {i + 1}
            </Label>
            <SourceSelect
              id={`${idPrefix}-${i}`}
              value={s}
              options={options}
              onChange={(v) =>
                v && onChange(slots.map((x, k) => (k === i ? v : x)))
              }
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove ${noun.toLowerCase()} ${i + 1}`}
              disabled={slots.length <= min}
              onClick={() => onChange(slots.filter((_, k) => k !== i))}
            >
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
export function CourtOrder({
  value,
  courts,
  onChange,
  max,
}: {
  value: number[];
  courts: { id: number; name: string }[];
  onChange: (v: number[]) => void;
  max?: number;
}) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs text-muted-foreground">
        Click courts in the order matches should be assigned: match 1 goes on
        the court numbered 1, match 2 on 2, and so on.
      </p>
      <div className="flex flex-wrap gap-1.5">
        {courts.map((c) => {
          const i = value.indexOf(c.id);
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={i >= 0}
              onClick={() =>
                i >= 0
                  ? onChange(value.filter((x) => x !== c.id))
                  : (!max || value.length < max) && onChange([...value, c.id])
              }
              className={cn(
                "flex h-9 items-center gap-1.5 rounded-md border px-2.5 text-sm font-medium transition-colors",
                i >= 0
                  ? "border-primary bg-primary text-primary-foreground"
                  : "bg-card hover:bg-accent",
              )}
            >
              {i >= 0 && (
                <span className="grid size-5 place-items-center rounded-full bg-primary-foreground text-xs font-bold text-primary">
                  {i + 1}
                </span>
              )}
              {c.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Edit a match format. */
export function FormatEditor({
  value,
  onChange,
  idPrefix,
}: {
  value: MatchFormat;
  onChange: (f: MatchFormat) => void;
  idPrefix: string;
}) {
  const [targets, setTargets] = useState(value.targets.join("/"));
  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Labeled label="Play" htmlFor={`${idPrefix}-mode`}>
          <NativeSelect
            id={`${idPrefix}-mode`}
            value={value.mode}
            onChange={(e) =>
              onChange({
                ...value,
                mode: e.target.value as MatchFormat["mode"],
              })
            }
            className="h-9 text-sm"
          >
            <NativeSelectOption value="best_of">Best of</NativeSelectOption>
            <NativeSelectOption value="fixed_sets">
              Every set
            </NativeSelectOption>
          </NativeSelect>
        </Labeled>
        <Labeled label="Sets" htmlFor={`${idPrefix}-sets`}>
          <Input
            id={`${idPrefix}-sets`}
            type="number"
            min={1}
            max={7}
            value={value.sets}
            onChange={(e) =>
              onChange({
                ...value,
                sets: Math.max(1, Number(e.target.value) || 1),
              })
            }
            className="h-9"
          />
        </Labeled>
        <Labeled label="Points (per set)" htmlFor={`${idPrefix}-targets`}>
          <Input
            id={`${idPrefix}-targets`}
            value={targets}
            onChange={(e) => {
              setTargets(e.target.value);
              const t = e.target.value
                .split(/[\/, ]+/)
                .map(Number)
                .filter((n) => n > 0 && n < 100);
              if (t.length) onChange({ ...value, targets: t });
            }}
            className="h-9"
          />
        </Labeled>
        <Labeled label="Sets start at" htmlFor={`${idPrefix}-start`}>
          <Input
            id={`${idPrefix}-start`}
            type="number"
            min={0}
            max={20}
            value={value.startAt ?? 0}
            onChange={(e) =>
              onChange({
                ...value,
                startAt: Number(e.target.value) || undefined,
              })
            }
            className="h-9"
          />
        </Labeled>
        <Labeled label="Cap (0 = none)" htmlFor={`${idPrefix}-cap`}>
          <Input
            id={`${idPrefix}-cap`}
            type="number"
            min={0}
            max={99}
            value={value.cap ?? 0}
            onChange={(e) =>
              onChange({ ...value, cap: Number(e.target.value) || null })
            }
            className="h-9"
          />
        </Labeled>
      </div>
      {!!value.startAt && value.mode === "best_of" && value.sets >= 3 && (
        <Label htmlFor={`${idPrefix}-startDecider`} className="flex items-center gap-2 text-sm font-normal">
          <input
            id={`${idPrefix}-startDecider`}
            type="checkbox"
            className="size-4 accent-primary"
            checked={!!value.startDecider}
            onChange={(e) => onChange({ ...value, startDecider: e.target.checked || undefined })}
          />
          Set {value.sets} (the deciding set) also starts at {value.startAt}-{value.startAt}
          <span className="text-muted-foreground">(off: it starts at 0-0)</span>
        </Label>
      )}
      <span className="text-xs text-muted-foreground">
        {describeFormat(value)}
      </span>
    </div>
  );
}

const ALL_TB = Object.keys(TIEBREAKER_LABELS) as TiebreakerKey[];

/** Ordered tiebreakers: chips with move/remove, and a picker to add. */
export function TiebreakerEditor({
  value,
  onChange,
  id,
}: {
  value: TiebreakerKey[];
  onChange: (v: TiebreakerKey[]) => void;
  id: string;
}) {
  const rest = ALL_TB.filter((k) => !value.includes(k));
  return (
    <div className="flex flex-col gap-1.5">
      <ol className="flex flex-wrap gap-1.5">
        {value.map((k, i) => (
          <li
            key={k}
            className="flex h-8 items-center gap-1 rounded-md border bg-card pr-1 pl-2 text-sm"
          >
            <span className="text-xs text-muted-foreground">{i + 1}.</span>{" "}
            {TIEBREAKER_LABELS[k]}
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Move ${TIEBREAKER_LABELS[k]} earlier`}
              disabled={i === 0}
              onClick={() => onChange(swap(value, i, i - 1))}
            >
              <ArrowUp />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Move ${TIEBREAKER_LABELS[k]} later`}
              disabled={i === value.length - 1}
              onClick={() => onChange(swap(value, i, i + 1))}
            >
              <ArrowDown />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove ${TIEBREAKER_LABELS[k]}`}
              onClick={() => onChange(value.filter((x) => x !== k))}
            >
              <X />
            </Button>
          </li>
        ))}
      </ol>
      {rest.length > 0 && (
        <NativeSelect
          id={id}
          aria-label="Add a tiebreaker"
          value=""
          onChange={(e) =>
            e.target.value &&
            onChange([...value, e.target.value as TiebreakerKey])
          }
          wrapperClassName="w-56"
          className="h-9 text-sm"
        >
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
        onChange={(e) =>
          onChange(e.target.value ? Math.max(1, Number(e.target.value)) : null)
        }
        className="h-9"
      />
    </Labeled>
  );
}
