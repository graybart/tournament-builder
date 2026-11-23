"use client";

// Spreadsheet view: every match the plan will create, one row each, sorted by time.
// Times, courts, labels and refs are edited in place; team sources open the stage editor.
import { Pencil } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
  KIND_LABEL,
  bracketMatches,
  poolNameOf,
  poolGroups,
  poolSizesOf,
  sourceOptions,
  srcLabel,
  standardOrder,
  swissGroups,
  swissMatchOptions,
  waveGroupsOf,
  waveRefLabel,
  type FormatPlan,
  type PlanBlock,
  type PlanBracket,
  type PlanSwiss,
  type Src,
  type WaveRef,
} from "@/engine/plan";
import { SourceSelect } from "./controls";
import type { EditorCtx } from "./BlockEditor";

interface Row {
  key: string;
  phase: number;
  block: PlanBlock;
  label: string;
  time: string | null;
  court: number | null;
  a: string;
  b: string;
  ref: string;
  /** Inline edits this row supports. */
  setTime?: (v: string | null) => void;
  setCourt?: (v: number | null) => void;
  setLabel?: (v: string) => void;
  refValue?: WaveRef | null;
  setRef?: (v: WaveRef | null) => void;
  refDefault?: string;
  /** Own minutes at the level this row edits (stage, round or match); null = inherited. */
  minutes?: number | null;
  /** What it inherits when empty. */
  minutesInherit?: number;
  setMinutes?: (v: number | null) => void;
  /** Where the minutes apply (shown as a hint). */
  minutesScope?: string;
  /** Extra ref choices for this row (a Swiss's earlier matches). */
  refExtra?: { src: WaveRef; label: string; group: string }[];
}

const addMinutes = (hhmm: string, mins: number) => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  const t = h * 60 + m + mins;
  return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

export function GridView({
  plan,
  ctx,
  update,
  onEdit,
}: {
  plan: FormatPlan;
  ctx: EditorCtx;
  update: (fn: (p: FormatPlan) => FormatPlan) => void;
  onEdit: (id: string) => void;
}) {
  const teamName = (id: number) => ctx.teams.find((t) => t.id === id)?.name ?? "Team";
  const label = (s: Src) => srcLabel(s, plan, teamName);
  const phaseOf = (id: string, round?: number) => {
    const i = plan.phases.findIndex((p) => p.items.some((x) => x.block === id && (round === undefined || (x.round ?? 1) === round)));
    return i < 0 ? 99 : i;
  };
  const edit = <B extends PlanBlock>(id: string, fn: (b: B) => void) =>
    update((p) => {
      const b = p.blocks.find((x) => x.id === id) as B | undefined;
      if (b) fn(b);
      return p;
    });
  const allOptions = sourceOptions(plan, { seeds: ctx.seeds, teams: ctx.teams });
  const dflt = ctx.defaultMinutes ?? 50;

  const rows: Row[] = [];
  for (const block of plan.blocks) {
    if (block.kind === "pools") {
      const sizes = poolSizesOf(block);
      const groups = poolGroups(block).map((g) => g.map((i) => block.teams[i]!));
      groups.forEach((members, pi) => {
        const order = block.order ?? standardOrder(sizes[pi] ?? 4);
        const name = poolNameOf(block, pi);
        order.forEach(([a, c, r], k) => {
          const who = (pos: number) => `${name} #${pos}${members[pos - 1] ? ` (${label(members[pos - 1]!)})` : ""}`;
          rows.push({
            key: `${block.id}-${pi}-${k}`,
            phase: phaseOf(block.id),
            block,
            label: `${name} M${k + 1}`,
            time: block.start ? (block.every ? addMinutes(block.start, k * block.every) : k === 0 ? block.start : null) : null,
            court: block.courtIds[pi] ?? null,
            a: who(a),
            b: who(c),
            ref: r ? who(r) : "—",
            setCourt: (v) => edit(block.id, (x: typeof block) => void (x.courtIds[pi] = v ?? 0)),
            minutes: block.minutes ?? null,
            minutesInherit: dflt,
            minutesScope: "every pool match",
            setMinutes: (v) => edit(block.id, (x: typeof block) => void (x.minutes = v)),
            ...(k === 0 && pi === 0 ? { setTime: (v: string | null) => edit(block.id, (x: typeof block) => void (x.start = v)) } : {}),
          });
        });
      });
    } else if (block.kind === "swiss") {
      swissRows(block, plan, label, phaseOf, edit, rows, dflt);
    } else {
      bracketRows(block, label, phaseOf, edit, rows, dflt);
    }
  }
  rows.sort((x, y) => (x.time ?? "99:99").localeCompare(y.time ?? "99:99") || x.phase - y.phase || (x.court ?? 999) - (y.court ?? 999));

  if (!rows.length) return <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">No matches yet. Add a stage in the Rounds or Flow view.</p>;

  return (
    <div className="-mx-4 overflow-x-auto px-4">
      <table className="w-full min-w-[960px] border-separate border-spacing-0 text-sm">
        <thead className="sticky top-0 bg-background text-left text-xs text-muted-foreground">
          <tr>
            {["Time", "Court", "Min", "Stage", "Match", "Team A", "Team B", "Ref", ""].map((h) => (
              <th key={h} className="border-b px-2 py-2 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="align-middle hover:bg-muted/40">
              <td className="border-b px-2 py-1">
                {r.setTime ? (
                  <Input aria-label={`${r.label} time`} type="time" value={r.time ?? ""} onChange={(e) => r.setTime!(e.target.value || null)} className="h-8 w-32" />
                ) : (
                  <span className="tabular-nums text-muted-foreground">{r.time ?? "—"}</span>
                )}
              </td>
              <td className="border-b px-2 py-1">
                {r.setCourt ? (
                  <NativeSelect aria-label={`${r.label} court`} value={r.court ?? ""} onChange={(e) => r.setCourt!(e.target.value ? Number(e.target.value) : null)} wrapperClassName="w-28" className="h-8 text-sm">
                    <NativeSelectOption value="">—</NativeSelectOption>
                    {ctx.courts.map((c) => (
                      <NativeSelectOption key={c.id} value={c.id}>
                        {c.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                ) : (
                  (ctx.courts.find((c) => c.id === r.court)?.name ?? "—")
                )}
              </td>
              <td className="border-b px-2 py-1">
                {r.setMinutes ? (
                  <Input
                    aria-label={`${r.label} minutes`}
                    title={r.minutesScope ? `Applies to ${r.minutesScope}` : undefined}
                    type="number"
                    min={5}
                    max={600}
                    value={r.minutes ?? ""}
                    placeholder={String(r.minutesInherit ?? "")}
                    onChange={(e) => r.setMinutes!(e.target.value ? Number(e.target.value) : null)}
                    className="h-8 w-20"
                  />
                ) : (
                  <span className="text-muted-foreground tabular-nums">{r.minutes ?? r.minutesInherit}</span>
                )}
              </td>
              <td className="border-b px-2 py-1 whitespace-nowrap">
                <Badge variant="outline" className="mr-1">
                  {KIND_LABEL[r.block.kind]}
                </Badge>
                {r.block.name}
              </td>
              <td className="border-b px-2 py-1">
                {r.setLabel ? <Input aria-label="Match label" value={r.label} onChange={(e) => r.setLabel!(e.target.value)} className="h-8 w-24" /> : <span className="font-medium whitespace-nowrap">{r.label}</span>}
              </td>
              <td className="border-b px-2 py-1">{r.a}</td>
              <td className="border-b px-2 py-1">{r.b}</td>
              <td className="border-b px-2 py-1">
                {r.setRef ? (
                  <SourceSelect<WaveRef> value={r.refValue ?? null} options={[...(r.refExtra ?? []), ...allOptions]} allowNone noneLabel={r.refDefault ?? "No ref"} onChange={r.setRef} className="min-w-44" />
                ) : (
                  <span className="text-muted-foreground">{r.ref}</span>
                )}
              </td>
              <td className="border-b px-2 py-1">
                <Button type="button" variant="ghost" size="icon-xs" aria-label={`Edit ${r.block.name}`} onClick={() => onEdit(r.block.id)}>
                  <Pencil />
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function swissRows(
  block: PlanSwiss,
  plan: FormatPlan,
  label: (s: Src) => string,
  phaseOf: (id: string, round?: number) => number,
  edit: <B extends PlanBlock>(id: string, fn: (b: B) => void) => void,
  rows: Row[],
  dflt: number,
) {
  const half = Math.floor(block.teams.length / 2);
  block.rounds.forEach((round, ri) => {
    const plays = waveGroupsOf(block, ri + 1);
    round.waves.forEach((w, wi) => {
      // Round 1: pairs alternate between waves. Later: the record group(s) this wave plays.
      let pairs: [string, string][];
      if (ri === 0) {
        const idx = Array.from({ length: half }, (_, i) => i).filter((i) => i % round.waves.length === wi);
        pairs = idx.map((i) =>
          round.pairing === "fold"
            ? [label(block.teams[i]!), label(block.teams[i + half]!)]
            : [label(block.teams[2 * i]!), label(block.teams[2 * i + 1]!)],
        );
      } else {
        const groups = swissGroups(block, ri + 1);
        pairs = (plays[wi] ?? []).flatMap((g) => {
          const n = groups.find((x) => x.wins === g.wins && x.losses === g.losses)?.teams ?? 0;
          return Array.from({ length: Math.floor(n / 2) }, () => [`${g.wins}-${g.losses} draw`, `${g.wins}-${g.losses} draw`] as [string, string]);
        });
      }
      const extra = swissMatchOptions(block, ri + 1, wi);
      pairs.forEach(([a, b], i) => {
        const per = w.refs.kind === "teams" ? (w.refs.teams[i] ?? null) : null;
        const refText =
          w.refs.kind === "none"
            ? "—"
            : w.refs.kind === "teams"
              ? per
                ? waveRefLabel(per, plan, block)
                : "—"
              : `${w.refs.result === "winner" ? "Winner" : "Loser"} of ${block.rounds[w.refs.round - 1]?.waves[w.refs.wave]?.label ?? "?"} match ${i + 1}`;
        rows.push({
          key: `${block.id}-${ri}-${wi}-${i}`,
          phase: phaseOf(block.id, ri + 1),
          block,
          label: `${w.label}-${i + 1}`,
          time: w.start,
          court: w.courtIds.length ? w.courtIds[i % w.courtIds.length]! : null,
          a,
          b,
          ref: refText,
          setTime: (v) => edit(block.id, (x: PlanSwiss) => void (x.rounds[ri]!.waves[wi]!.start = v)),
          minutes: round.minutes ?? null,
          minutesInherit: block.minutes ?? dflt,
          minutesScope: `every round ${ri + 1} match`,
          setMinutes: (v) => edit(block.id, (x: PlanSwiss) => void (x.rounds[ri]!.minutes = v)),
          setCourt: (v) =>
            edit(block.id, (x: PlanSwiss) => {
              const c = x.rounds[ri]!.waves[wi]!.courtIds;
              while (c.length <= i) c.push(c[c.length - 1] ?? v ?? 0);
              c[i] = v ?? 0;
              x.rounds[ri]!.waves[wi]!.courtIds = c.filter((id) => id > 0);
            }),
          // Any wave's refs can be set match by match here (switches the wave to per-match refs).
          refExtra: extra,
          refValue:
            w.refs.kind === "teams"
              ? per
              : w.refs.kind === "wave"
                ? { kind: "swissMatch", round: w.refs.round, wave: w.refs.wave, match: i + 1, result: w.refs.result }
                : null,
          setRef: (v: WaveRef | null) =>
            edit(block.id, (x: PlanSwiss) => {
              const wave = x.rounds[ri]!.waves[wi]!;
              const n = pairs.length;
              const cur: (WaveRef | null)[] =
                wave.refs.kind === "teams"
                  ? [...wave.refs.teams]
                  : wave.refs.kind === "wave"
                    ? Array.from({ length: n }, (_, k) => ({ kind: "swissMatch", round: (wave.refs as { round: number }).round, wave: (wave.refs as { wave: number }).wave, match: k + 1, result: (wave.refs as { result: "winner" | "loser" }).result }) as WaveRef)
                    : [];
              while (cur.length < n) cur.push(null);
              cur[i] = v;
              wave.refs = { kind: "teams", teams: cur };
            }),
        });
      });
    });
  });
  void plan;
}

function bracketRows(
  block: PlanBracket,
  label: (s: Src) => string,
  phaseOf: (id: string, round?: number) => number,
  edit: <B extends PlanBlock>(id: string, fn: (b: B) => void) => void,
  rows: Row[],
  dflt: number,
) {
  const ms = bracketMatches(block);
  const perRound = new Map<number, number>();
  for (const m of ms) {
    const j = perRound.get(m.round) ?? 0;
    perRound.set(m.round, j + 1);
    const o = block.matches[m.key] ?? {};
    const rd = block.rounds[m.round - 1];
    const side = (s: typeof m.template.a) =>
      !s ? "?" : s.kind === "seed" ? `Line ${s.seed} (${block.lines[s.seed - 1] ? label(block.lines[s.seed - 1]!) : "?"})` : `${s.kind === "winner" ? "Winner" : "Loser"} ${ms.find((x) => x.template.key === s.key)?.label ?? ""}`;
    const feeder = m.template.work;
    rows.push({
      key: `${block.id}-${m.key}`,
      phase: phaseOf(block.id),
      block,
      label: m.label,
      time: o.start ?? rd?.start ?? null,
      court: o.courtId ?? (rd?.courtIds.length ? rd.courtIds[j % rd.courtIds.length]! : null),
      a: side(m.template.a),
      b: side(m.template.b),
      ref: "",
      setLabel: (v) => edit(block.id, (x: PlanBracket) => void (x.matches[m.key] = { ...x.matches[m.key], label: v || undefined })),
      minutes: o.minutes ?? null,
      minutesInherit: rd?.minutes ?? block.minutes ?? dflt,
      minutesScope: "this match",
      setMinutes: (v) => edit(block.id, (x: PlanBracket) => void (x.matches[m.key] = { ...x.matches[m.key], minutes: v ?? undefined })),
      setTime: (v) => edit(block.id, (x: PlanBracket) => void (x.matches[m.key] = { ...x.matches[m.key], start: v })),
      setCourt: (v) => edit(block.id, (x: PlanBracket) => void (x.matches[m.key] = { ...x.matches[m.key], courtId: v })),
      refValue: o.ref && o.ref.kind !== "none" ? (o.ref as Src) : null,
      refDefault: feeder ? `Default: ${feeder.kind === "loser" ? "Loser" : "Winner"} ${ms.find((x) => x.template.key === (feeder as { key: string }).key)?.label ?? ""}` : "No ref",
      setRef: (v) => edit(block.id, (x: PlanBracket) => void (x.matches[m.key] = { ...x.matches[m.key], ref: v && v.kind !== "swissMatch" ? v : undefined })),
    });
  }
}
