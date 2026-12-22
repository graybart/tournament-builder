"use client";

import { Plus, RotateCcw, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import {
  bracketMatches,
  bracketRoundCount,
  poolGroups,
  poolNameOf,
  poolSizesOf,
  sourceOptions,
  swissMatchOptions,
  waveGroupsOf,
  waveMatchCounts,
  waveRefLabel,
  srcLabel,
  standardOrder,
  swissGroups,
  type FormatPlan,
  type PlanBlock,
  type PlanBracket,
  type PlanPools,
  type PlanSwiss,
  type PlanWave,
  type Src,
  type WaveRef,
} from "@/engine/plan";
import { roundName } from "@/engine/bracket";
import { cn } from "@/lib/utils";
import { CourtOrder, FormatEditor, Labeled, MinutesInput, SlotList, SourceSelect, TiebreakerEditor } from "./controls";

export interface EditorCtx {
  courts: { id: number; name: string }[];
  teams: { id: number; name: string }[];
  seeds: number;
  /** Team currently holding each division seed (for labels). */
  seedNames?: Record<number, string>;
  /** Site default match length, for placeholders. */
  defaultMinutes?: number;
}

function Section({ title, children, hint }: { title: string; children: React.ReactNode; hint?: string }) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h3 className="text-sm font-bold">{title}</h3>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/** Edit one block of the plan. */
export function BlockEditor({
  plan,
  block,
  onChange,
  onDelete,
  ctx,
}: {
  plan: FormatPlan;
  block: PlanBlock;
  onChange: (b: PlanBlock) => void;
  onDelete: () => void;
  ctx: EditorCtx;
}) {
  const options = sourceOptions(plan, { seeds: ctx.seeds, teams: ctx.teams, exclude: block.id });
  const name = (id: number) => ctx.teams.find((t) => t.id === id)?.name ?? "Team";
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end gap-2">
        <Labeled label="Name" htmlFor="be-name" className="min-w-40 flex-1">
          <Input id="be-name" value={block.name} onChange={(e) => onChange({ ...block, name: e.target.value })} className="h-9" />
        </Labeled>
        <Button type="button" variant="outline-destructive" size="sm" className="h-9" onClick={onDelete}>
          <Trash2 /> Remove
        </Button>
      </div>
      {block.kind === "pools" && <PoolsEditor b={block} onChange={onChange} options={options} ctx={ctx} />}
      {block.kind === "swiss" && <SwissEditor b={block} onChange={onChange} options={options} ctx={ctx} plan={plan} />}
      {block.kind === "bracket" && <BracketEditor b={block} onChange={onChange} options={options} ctx={ctx} plan={plan} teamName={name} />}
    </div>
  );
}

function PoolsEditor({ b, onChange, options, ctx }: { b: PlanPools; onChange: (b: PlanBlock) => void; options: ReturnType<typeof sourceOptions>; ctx: EditorCtx }) {
  const groups = poolGroups(b);
  const sizes = poolSizesOf(b);
  const order = b.order ?? standardOrder(Math.max(...sizes, 2));
  const teamLabel = (i: number) => {
    const src = b.teams[i]!;
    const base = srcLabel(src, { version: 1, phases: [], blocks: [] }, (id) => ctx.teams.find((t) => t.id === id)?.name ?? "Team");
    const who = src.kind === "seed" ? ctx.seedNames?.[src.seed] : undefined;
    return who ? `${base} · ${who}` : base;
  };
  /** Put team i in pool p (switches to a manual assignment). */
  const moveTo = (i: number, p: number) => {
    const assign = b.teams.map((_, k) => groups.findIndex((g) => g.includes(k)));
    assign[i] = p;
    set({ assign });
  };
  const manual = !!b.assign?.some((x) => x !== null && x !== undefined);
  const direct = options.filter((o) => o.src.kind === "seed" || o.src.kind === "team");
  const set = (patch: Partial<PlanPools>) => onChange({ ...b, ...patch });
  return (
    <>
      <Section title="Teams" hint="Listed in seed order. By default they're snaked into the pools (1→A, 2→B, … then back); move any team below.">
        <SlotList
          slots={b.teams}
          onChange={(teams) => {
            // Keep the pool size when the team count changes (24 in 6 pools → 8 teams in 2 pools).
            const perPool = b.teams.length && b.poolCount ? b.teams.length / b.poolCount : 4;
            const poolCount = Math.max(1, Math.min(Math.floor(teams.length / 2) || 1, Math.round(teams.length / perPool) || 1));
            set({ teams, poolCount, assign: teams.length === b.teams.length ? b.assign : null });
          }}
          options={direct}
          noun="Team"
          idPrefix="pt"
        />
      </Section>
      <Separator />
      <Section title="Pools">
        <Labeled label="Number of pools" htmlFor="pp-count" className="w-40">
          <Input id="pp-count" type="number" min={1} max={26} value={b.poolCount} onChange={(e) => set({ poolCount: Math.max(1, Number(e.target.value) || 1) })} className="h-9" />
        </Labeled>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge variant={manual ? "warning" : "secondary"}>{manual ? "Placed by hand" : "Snake order"}</Badge>
          {manual && (
            <Button type="button" variant="ghost" size="sm" onClick={() => set({ assign: null })}>
              <RotateCcw /> Back to snake
            </Button>
          )}
        </div>
        <ul className="grid gap-2 sm:grid-cols-2">
          {sizes.map((sz, i) => (
            <li key={i} className="flex flex-col gap-1.5 rounded-md border p-2">
              <div className="flex items-center gap-2">
                <Input aria-label={`Pool ${i + 1} name`} value={b.poolNames[i] ?? ""} placeholder={poolNameOf(b, i)} onChange={(e) => set({ poolNames: Object.assign([...b.poolNames], { [i]: e.target.value }) })} className="h-8" />
                <Badge variant="secondary">{sz} teams</Badge>
              </div>
              <NativeSelect aria-label={`${poolNameOf(b, i)} court`} value={b.courtIds[i] ?? ""} onChange={(e) => set({ courtIds: Object.assign([...b.courtIds], { [i]: Number(e.target.value) }) })} className="h-8 text-sm">
                <NativeSelectOption value="">Court…</NativeSelectOption>
                {ctx.courts.map((c) => (
                  <NativeSelectOption key={c.id} value={c.id}>
                    {c.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <ol className="flex flex-col gap-1">
                {(groups[i] ?? []).map((ti, pos) => (
                  <li key={ti} className="flex items-center gap-2 text-sm">
                    <span className="w-5 text-right text-xs text-muted-foreground tabular-nums">{pos + 1}</span>
                    <span className="min-w-0 flex-1 truncate">{teamLabel(ti)}</span>
                    <NativeSelect aria-label={`Pool for ${teamLabel(ti)}`} value={i} onChange={(e) => moveTo(ti, Number(e.target.value))} wrapperClassName="w-28" className="h-7 text-xs">
                      {sizes.map((_, p) => (
                        <NativeSelectOption key={p} value={p}>
                          {poolNameOf(b, p)}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ul>
      </Section>
      <Separator />
      <Section title="Timing">
        <div className="flex flex-wrap gap-3">
          <Labeled label="First match" htmlFor="pp-start" className="w-32">
            <Input id="pp-start" type="time" value={b.start ?? ""} onChange={(e) => set({ start: e.target.value || null })} className="h-9" />
          </Labeled>
          <Labeled label="Minutes between matches (0 = back to back)" htmlFor="pp-every" className="w-64">
            <Input id="pp-every" type="number" min={0} max={180} value={b.every ?? 0} onChange={(e) => set({ every: Number(e.target.value) || null })} className="h-9" />
          </Labeled>
          <MinutesInput id="pp-min" value={b.minutes} onChange={(minutes) => set({ minutes })} inherit={`${ctx.defaultMinutes ?? 50} (site default)`} label="Expected minutes per match" className="w-48" />
        </div>
      </Section>
      <Separator />
      <Section title="Match order" hint="By pool position (1 = top seed in the pool). The same order is used in every pool.">
        <ol className="flex flex-col gap-1.5">
          {order.map(([a, c, r], i) => (
            <li key={i} className="flex flex-wrap items-center gap-1.5 text-sm">
              <span className="w-6 text-muted-foreground">{i + 1}.</span>
              {[a, c].map((v, side) => (
                <Input
                  key={side}
                  aria-label={`Match ${i + 1} team ${side + 1}`}
                  type="number"
                  min={1}
                  value={v}
                  onChange={(e) => set({ order: order.map((o, k) => (k === i ? (side ? [o[0], Number(e.target.value), o[2]] : [Number(e.target.value), o[1], o[2]]) : o)) })}
                  className="h-8 w-14"
                />
              )).reduce<React.ReactNode[]>((acc, el, k) => (k ? [...acc, <span key="v">v</span>, el] : [el]), [])}
              <span className="text-muted-foreground">ref</span>
              <Input aria-label={`Match ${i + 1} ref`} type="number" min={0} value={r ?? 0} onChange={(e) => set({ order: order.map((o, k) => (k === i ? [o[0], o[1], Number(e.target.value) || null] : o)) })} className="h-8 w-14" />
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove match ${i + 1}`} onClick={() => set({ order: order.filter((_, k) => k !== i) })}>
                <X />
              </Button>
            </li>
          ))}
        </ol>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => set({ order: [...order, [1, 2, null]] })}>
            <Plus /> Add match
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => set({ order: null })}>
            <RotateCcw /> Standard order
          </Button>
        </div>
      </Section>
      <Separator />
      <Section title="Scoring">
        <FormatEditor idPrefix="pp-f" value={b.format} onChange={(format) => set({ format })} />
      </Section>
      <Section title="Pool standings order" hint="Ties left after these are flagged for you to decide.">
        <TiebreakerEditor id="pp-tb" value={b.tiebreakers} onChange={(tiebreakers) => set({ tiebreakers })} />
      </Section>
      <Section title="Comparing pools" hint="Used for “best pool winner”, “2nd-best 2nd-place team”… across pools.">
        <TiebreakerEditor id="pp-cp" value={b.crossPool} onChange={(crossPool) => set({ crossPool })} />
      </Section>
    </>
  );
}

function RefsEditor({
  refs,
  onChange,
  options,
  waves,
  idPrefix,
  matches,
}: {
  refs: PlanWave["refs"];
  onChange: (r: PlanWave["refs"]) => void;
  /** Team sources plus this Swiss's earlier matches. */
  options: { src: WaveRef; label: string; group: string }[];
  waves: { round: number; wave: number; label: string }[];
  idPrefix: string;
  /** How many matches this wave has. */
  matches: number;
}) {
  const value = refs.kind === "wave" ? `wave:${refs.round}:${refs.wave}:${refs.result}` : refs.kind;
  const perMatch = refs.kind === "teams" ? refs.teams : [];
  return (
    <div className="flex flex-col gap-1.5">
      <NativeSelect
        id={idPrefix}
        value={value}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "none") onChange({ kind: "none" });
          else if (v === "teams") {
            // Start from what the current rule means, so switching modes keeps it.
            const start: (WaveRef | null)[] =
              refs.kind === "wave"
                ? Array.from({ length: matches }, (_, i) => ({ kind: "swissMatch", round: refs.round, wave: refs.wave, match: i + 1, result: refs.result }))
                : refs.kind === "teams"
                  ? refs.teams
                  : [];
            onChange({ kind: "teams", teams: start });
          } else {
            const [, r, w, res] = v.split(":");
            onChange({ kind: "wave", round: Number(r), wave: Number(w), result: res as "winner" | "loser" });
          }
        }}
        className="h-9 text-sm"
      >
        <NativeSelectOption value="none">No refs</NativeSelectOption>
        <NativeSelectOption value="teams">Choose for each match</NativeSelectOption>
        {waves.length > 0 && (
          <optgroup label="Same court slot as an earlier wave">
            {waves.flatMap((w) =>
              (["loser", "winner"] as const).map((res) => (
                <NativeSelectOption key={`${w.round}-${w.wave}-${res}`} value={`wave:${w.round}:${w.wave}:${res}`}>
                  {res === "winner" ? "Winner" : "Loser"} of {w.label} match 1, 2, … refs match 1, 2, …
                </NativeSelectOption>
              )),
            )}
          </optgroup>
        )}
      </NativeSelect>
      {refs.kind === "teams" && (
        <ol className="flex flex-col gap-1">
          {Array.from({ length: Math.max(matches, perMatch.length) }, (_, i) => (
            <li key={i} className="flex items-center gap-2">
              <span className={cn("w-16 shrink-0 text-xs", i >= matches ? "text-warning" : "text-muted-foreground")}>Match {i + 1}</span>
              <SourceSelect<WaveRef>
                value={perMatch[i] ?? null}
                options={options}
                allowNone
                noneLabel="No ref"
                onChange={(v) => {
                  const next = Array.from({ length: Math.max(matches, perMatch.length) }, (_, k) => perMatch[k] ?? null);
                  next[i] = v;
                  onChange({ kind: "teams", teams: next.slice(0, Math.max(matches, i + 1)) });
                }}
              />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function SwissEditor({ b, onChange, options, ctx, plan }: { b: PlanSwiss; onChange: (b: PlanBlock) => void; options: ReturnType<typeof sourceOptions>; ctx: EditorCtx; plan: FormatPlan }) {
  const set = (patch: Partial<PlanSwiss>) => onChange({ ...b, ...patch });
  const setRound = (i: number, patch: Partial<PlanSwiss["rounds"][number]>) => set({ rounds: b.rounds.map((r, k) => (k === i ? { ...r, ...patch } : r)) });
  const half = b.teams.length / 2;
  void plan;
  return (
    <>
      <Section title="Teams" hint="In seed order. Round 1 uses this order; after that, only records matter.">
        <SlotList slots={b.teams} onChange={(teams) => set({ teams })} options={options} noun="Team" idPrefix="st" />
      </Section>
      <Separator />
      <Section title="Rules">
        <div className="flex flex-wrap items-end gap-3">
          <Labeled label="Teams stop at this many losses (0 = never)" htmlFor="sw-elim" className="w-72">
            <Input id="sw-elim" type="number" min={0} max={9} value={b.eliminateAtLosses ?? 0} onChange={(e) => set({ eliminateAtLosses: Number(e.target.value) || null })} className="h-9" />
          </Labeled>
          <Label className="flex h-9 items-center gap-2 font-normal">
            <Switch checked={b.avoidRematches} onCheckedChange={(avoidRematches) => set({ avoidRematches })} /> Re-draw to avoid rematches
          </Label>
          <MinutesInput id="sw-min" value={b.minutes} onChange={(minutes) => set({ minutes })} inherit={`${ctx.defaultMinutes ?? 50} (site default)`} label="Expected minutes per match" className="w-48" />
        </div>
      </Section>
      <Separator />
      <Section title="Rounds" hint="Each round after the first is a draw: teams are grouped by win-loss record and paired at random within their group. Each group plays as its own wave.">
        {b.rounds.map((r, ri) => {
          const groups = ri === 0 ? [] : swissGroups(b, ri + 1);
          const priorWaves = b.rounds.slice(0, ri + 1).flatMap((rr, rk) => rr.waves.map((w, wk) => ({ round: rk + 1, wave: wk, label: w.label }))).filter((w) => !(w.round === ri + 1));
          return (
            <fieldset key={ri} className="flex flex-col gap-3 rounded-lg border p-3">
              <legend className="px-1 text-sm font-bold">Round {ri + 1}</legend>
              <div className="flex flex-wrap items-end gap-3">
                <Labeled label="Pairing" htmlFor={`sr${ri}-pair`} className="w-72">
                  <NativeSelect id={`sr${ri}-pair`} value={r.pairing} onChange={(e) => setRound(ri, { pairing: e.target.value as "fold" | "seeded" | "draw" })} disabled={ri > 0} className="h-9 text-sm">
                    {ri === 0 ? (
                      <>
                        <NativeSelectOption value="fold">Top half v bottom half (1v{half + 1}, 2v{half + 2}…)</NativeSelectOption>
                        <NativeSelectOption value="seeded">Neighbors (1v2, 3v4…)</NativeSelectOption>
                      </>
                    ) : (
                      <NativeSelectOption value="draw">Draw within each record group</NativeSelectOption>
                    )}
                  </NativeSelect>
                </Labeled>
                <Label className="flex h-9 items-center gap-2 font-normal">
                  <Checkbox checked={!!r.format} onCheckedChange={(c) => setRound(ri, { format: c ? { ...b.format } : null })} /> Own scoring this round
                </Label>
                <MinutesInput id={`sr${ri}-min`} value={r.minutes} onChange={(minutes) => setRound(ri, { minutes })} inherit={b.minutes ? `${b.minutes} (stage)` : `${ctx.defaultMinutes ?? 50} (site default)`} label="Minutes this round" className="w-44" />
              </div>
              {r.format && <FormatEditor idPrefix={`sr${ri}-f`} value={r.format} onChange={(format) => setRound(ri, { format })} />}
              {ri === 0 ? (
                <p className="text-xs text-muted-foreground">Pairs alternate between waves: pair 1 → first wave, pair 2 → second wave, and so on.</p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Record groups this round: {groups.map((g) => `${g.wins}-${g.losses} (${g.teams} teams)`).join(", ")}. Pick which group each wave plays; waves left on
                  “automatic” take the remaining groups, fewest wins first.
                </p>
              )}
              {r.waves.map((w, wi) => {
                const counts = waveMatchCounts(b, ri + 1);
                const plays = waveGroupsOf(b, ri + 1)[wi] ?? [];
                const matchCount = counts[wi] ?? 0;
                const setWave = (patch: Partial<PlanWave>) => setRound(ri, { waves: r.waves.map((x, k) => (k === wi ? { ...x, ...patch } : x)) });
                const refOptions = [...swissMatchOptions(b, ri + 1, wi), ...options];
                return (
                  <div key={wi} className="flex flex-col gap-2 rounded-md bg-muted/50 p-2">
                    <div className="flex flex-wrap items-end gap-2">
                      <Labeled label="Wave" htmlFor={`sr${ri}w${wi}-l`} className="w-20">
                        <Input id={`sr${ri}w${wi}-l`} value={w.label} onChange={(e) => setWave({ label: e.target.value })} className="h-9" />
                      </Labeled>
                      <Labeled label="Not before" htmlFor={`sr${ri}w${wi}-s`} className="w-32">
                        <Input id={`sr${ri}w${wi}-s`} type="time" value={w.start ?? ""} onChange={(e) => setWave({ start: e.target.value || null })} className="h-9" />
                      </Labeled>
                      {ri > 0 && (
                        <Labeled label="Plays" htmlFor={`sr${ri}w${wi}-g`} className="w-44">
                          <NativeSelect
                            id={`sr${ri}w${wi}-g`}
                            value={w.group ? `${w.group.wins}-${w.group.losses}` : ""}
                            onChange={(e) => {
                              const [wins, losses] = e.target.value.split("-").map(Number);
                              setWave({ group: e.target.value ? { wins: wins!, losses: losses! } : null });
                            }}
                            className="h-9 text-sm"
                          >
                            <NativeSelectOption value="">Automatic{!w.group && plays.length ? ` (${plays.map((g) => `${g.wins}-${g.losses}`).join(" + ")})` : ""}</NativeSelectOption>
                            {groups.map((g) => (
                              <NativeSelectOption key={`${g.wins}-${g.losses}`} value={`${g.wins}-${g.losses}`}>
                                {g.wins}-{g.losses} group
                              </NativeSelectOption>
                            ))}
                          </NativeSelect>
                        </Labeled>
                      )}
                      <span className="pb-2 text-sm">
                        {plays.map((g) => (
                          <Badge key={`${g.wins}-${g.losses}`} variant="gold" className="mr-1">
                            {g.wins}-{g.losses}
                          </Badge>
                        ))}
                        {matchCount} match{matchCount === 1 ? "" : "es"}
                      </span>
                      <Button type="button" variant="ghost" size="icon-sm" className="ml-auto" aria-label={`Remove wave ${w.label}`} disabled={r.waves.length <= 1} onClick={() => setRound(ri, { waves: r.waves.filter((_, k) => k !== wi) })}>
                        <X />
                      </Button>
                    </div>
                    {ri > 0 && plays.length === 0 && <p className="text-xs text-warning">No record group is left for this wave, so it will have no matches.</p>}
                    <Labeled label="Courts, in match order">
                      <CourtOrder value={w.courtIds} courts={ctx.courts} onChange={(courtIds) => setWave({ courtIds })} />
                    </Labeled>
                    <Labeled label="Refs" htmlFor={`sr${ri}w${wi}-ref`}>
                      <RefsEditor
                        idPrefix={`sr${ri}w${wi}-ref`}
                        refs={w.refs}
                        matches={matchCount}
                        onChange={(refs) => setWave({ refs })}
                        options={refOptions}
                        waves={[...priorWaves, ...r.waves.slice(0, wi).map((x, k) => ({ round: ri + 1, wave: k, label: x.label }))]}
                      />
                    </Labeled>
                  </div>
                );
              })}
              {ri > 0 && groups.length > r.waves.length && (
                <p className="text-xs text-warning">
                  This round has {groups.length} record groups but {r.waves.length} wave{r.waves.length > 1 ? "s" : ""}; groups without their own wave join the last one.
                </p>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="self-start"
                onClick={() => setRound(ri, { waves: [...r.waves, { label: `${ri + 1}${String.fromCharCode(65 + r.waves.length)}`, start: null, courtIds: [], refs: { kind: "none" } }] })}
              >
                <Plus /> Add wave
              </Button>
            </fieldset>
          );
        })}
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const n = b.rounds.length + 1;
              const groups = swissGroups(b, n);
              set({ rounds: [...b.rounds, { pairing: "draw", format: null, waves: groups.map((_, i) => ({ label: `${n}${String.fromCharCode(65 + i)}`, start: null, courtIds: [], refs: { kind: "none" } })) }] });
            }}
          >
            <Plus /> Add round
          </Button>
          <Button type="button" variant="ghost" size="sm" disabled={b.rounds.length <= 1} onClick={() => set({ rounds: b.rounds.slice(0, -1) })}>
            Remove last round
          </Button>
        </div>
      </Section>
      <Separator />
      <Section title="Final order" hint="What “1st Swiss”, “2nd Swiss”… mean for later stages.">
        <NativeSelect aria-label="Final order" value={b.ranking.mode} onChange={(e) => set({ ranking: { ...b.ranking, mode: e.target.value as "tiers" | "standings" } })} wrapperClassName="max-w-md" className="h-9 text-sm">
          <NativeSelectOption value="tiers">Tiers: by wins, top group of the last round first</NativeSelectOption>
          <NativeSelectOption value="standings">Standings (tiebreakers only)</NativeSelectOption>
        </NativeSelect>
        <Labeled label={b.ranking.mode === "tiers" ? "Within a tier" : "Tiebreakers"}>
          <TiebreakerEditor id="sw-tb" value={b.ranking.tiebreakers} onChange={(tiebreakers) => set({ ranking: { ...b.ranking, tiebreakers } })} />
        </Labeled>
        <Label className="flex items-center gap-2 font-normal">
          <Switch checked={b.ranking.separateFinalOpponents} onCheckedChange={(separateFinalOpponents) => set({ ranking: { ...b.ranking, separateFinalOpponents } })} />
          If #1’s last opponent finishes 4th, swap 3rd and 4th
        </Label>
      </Section>
      <Separator />
      <Section title="Scoring">
        <FormatEditor idPrefix="sw-f" value={b.format} onChange={(format) => set({ format })} />
      </Section>
    </>
  );
}

function BracketEditor({
  b,
  onChange,
  options,
  ctx,
  plan,
  teamName,
}: {
  b: PlanBracket;
  onChange: (b: PlanBlock) => void;
  options: ReturnType<typeof sourceOptions>;
  ctx: EditorCtx;
  plan: FormatPlan;
  teamName: (id: number) => string;
}) {
  const set = (patch: Partial<PlanBracket>) => onChange({ ...b, ...patch });
  const ms = bracketMatches(b);
  const rounds = bracketRoundCount(b);
  const total = Math.max(0, ...bracketMatches({ ...b, roundsToPlay: null }).map((m) => m.round));
  const lineLabel = (i: number) => (b.lines[i - 1] ? srcLabel(b.lines[i - 1]!, plan, teamName) : "?");
  // Refs can come from any source or any match in the plan.
  const allOptions = sourceOptions(plan, { seeds: ctx.seeds, teams: ctx.teams });
  const setMatch = (key: string, patch: Partial<PlanBracket["matches"][string]>) => set({ matches: { ...b.matches, [key]: { ...b.matches[key], ...patch } } });
  const roundSched = (i: number) => b.rounds[i] ?? { start: null, courtIds: [] };
  const setRound = (i: number, patch: Partial<PlanBracket["rounds"][number]>) => {
    const next = Array.from({ length: Math.max(rounds, b.rounds.length) }, (_, k) => roundSched(k));
    next[i] = { ...next[i]!, ...patch };
    set({ rounds: next });
  };
  return (
    <>
      <Section title="Lines" hint="Line 1 is the top seed. First round: 1 v 8, 4 v 5, 3 v 6, 2 v 7 (for 8 lines).">
        <SlotList slots={b.lines} onChange={(lines) => set({ lines })} options={options} noun="Line" idPrefix="bl" />
      </Section>
      <Separator />
      <Section title="Shape">
        <div className="flex flex-wrap items-end gap-3">
          <Labeled label="Rounds to play" htmlFor="br-rtp" className="w-56" hint={`${total} rounds in a full bracket`}>
            <NativeSelect id="br-rtp" value={b.roundsToPlay ?? 0} onChange={(e) => set({ roundsToPlay: Number(e.target.value) || null })} className="h-9 text-sm">
              <NativeSelectOption value={0}>All (to a champion)</NativeSelectOption>
              {Array.from({ length: Math.max(0, total - 1) }, (_, i) => (
                <NativeSelectOption key={i} value={i + 1}>
                  Only the first {i + 1} round{i ? "s" : ""} (play-in)
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Labeled>
          <Label className="flex h-9 items-center gap-2 font-normal">
            <Switch checked={b.thirdPlace} onCheckedChange={(thirdPlace) => set({ thirdPlace })} disabled={!!b.roundsToPlay} /> Third-place match
          </Label>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Labeled label="Avoid first-round matchups that…" htmlFor="br-gs" className="w-64">
            <NativeSelect id="br-gs" value={b.guard?.scope ?? ""} onChange={(e) => set({ guard: e.target.value ? { lines: b.guard?.lines ?? [], scope: e.target.value as "previous" | "pool" } : null })} className="h-9 text-sm">
              <NativeSelectOption value="">(no rematch guard)</NativeSelectOption>
              <NativeSelectOption value="previous">already played earlier today</NativeSelectOption>
              <NativeSelectOption value="pool">were in the same pool</NativeSelectOption>
            </NativeSelect>
          </Labeled>
          {b.guard && (
            <Labeled label="…by moving these lines (fewest moves)" className="flex-1">
              <div className="flex flex-wrap gap-1.5">
                {b.lines.map((_, i) => {
                  const on = b.guard!.lines.includes(i + 1);
                  return (
                    <button
                      key={i}
                      type="button"
                      aria-pressed={on}
                      onClick={() => set({ guard: { ...b.guard!, lines: on ? b.guard!.lines.filter((x) => x !== i + 1) : [...b.guard!.lines, i + 1].sort((x, y) => x - y) } })}
                      className={`h-8 min-w-8 rounded-md border px-2 text-sm font-semibold ${on ? "border-primary bg-primary text-primary-foreground" : "bg-card"}`}
                    >
                      {i + 1}
                    </button>
                  );
                })}
              </div>
            </Labeled>
          )}
        </div>
      </Section>
      <Separator />
      <Section title="Scoring">
        <FormatEditor idPrefix="br-f" value={b.format} onChange={(format) => set({ format })} />
        <MinutesInput id="br-min" value={b.minutes} onChange={(minutes) => set({ minutes })} inherit={`${ctx.defaultMinutes ?? 50} (site default)`} label="Expected minutes per match" className="w-48" />
      </Section>
      <Separator />
      <Section title="Rounds and matches" hint="Each round’s start time and courts are defaults; set a court, time or ref on any match to override.">
        {Array.from({ length: rounds }, (_, ri) => {
          const rs = roundSched(ri);
          const own = b.roundFormats[ri] ?? null;
          return (
            <fieldset key={ri} className="flex flex-col gap-2 rounded-lg border p-3">
              <legend className="px-1 text-sm font-bold">{roundName(ri + 1, total)}</legend>
              <div className="flex flex-wrap items-end gap-3">
                <Labeled label="Not before" htmlFor={`brr${ri}-s`} className="w-32">
                  <Input id={`brr${ri}-s`} type="time" value={rs.start ?? ""} onChange={(e) => setRound(ri, { start: e.target.value || null })} className="h-9" />
                </Labeled>
                <MinutesInput id={`brr${ri}-min`} value={rs.minutes} onChange={(minutes) => setRound(ri, { minutes })} inherit={b.minutes ? `${b.minutes} (stage)` : `${ctx.defaultMinutes ?? 50} (site default)`} label="Minutes this round" className="w-44" />
                <Label className="flex h-9 items-center gap-2 font-normal">
                  <Checkbox
                    checked={!!own}
                    onCheckedChange={(c) => {
                      const rf = Array.from({ length: rounds }, (_, k) => b.roundFormats[k] ?? null);
                      rf[ri] = c ? { ...b.format } : null;
                      set({ roundFormats: rf });
                    }}
                  />
                  Own scoring this round
                </Label>
              </div>
              {own && (
                <FormatEditor
                  idPrefix={`brr${ri}-f`}
                  value={own}
                  onChange={(f) => {
                    const rf = Array.from({ length: rounds }, (_, k) => b.roundFormats[k] ?? null);
                    rf[ri] = f;
                    set({ roundFormats: rf });
                  }}
                />
              )}
              <Labeled label="Courts, in match order">
                <CourtOrder value={rs.courtIds} courts={ctx.courts} onChange={(courtIds) => setRound(ri, { courtIds })} />
              </Labeled>
              <ul className="flex flex-col divide-y rounded-md border">
                {ms
                  .filter((m) => m.round === ri + 1)
                  .map((m) => {
                    const o = b.matches[m.key] ?? {};
                    const a = m.template.a;
                    const c = m.template.b;
                    const side = (s: typeof a) =>
                      !s ? "?" : s.kind === "seed" ? `${s.seed}: ${lineLabel(s.seed)}` : `${s.kind === "winner" ? "W" : "L"} ${ms.find((x) => x.template.key === s.key)?.label ?? ""}`;
                    const refValue: Src | null = o.ref && o.ref.kind !== "none" ? (o.ref as Src) : null;
                    return (
                      <li key={m.key} className="flex flex-col gap-1.5 p-2 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <Input aria-label="Match label" value={o.label ?? ""} placeholder={m.label} onChange={(e) => setMatch(m.key, { label: e.target.value || undefined })} className="h-8 w-20" />
                          <span className="min-w-0 flex-1">
                            {side(a)} <span className="text-muted-foreground">v</span> {side(c)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <NativeSelect aria-label={`${m.label} court`} value={o.courtId ?? ""} onChange={(e) => setMatch(m.key, { courtId: e.target.value ? Number(e.target.value) : undefined })} wrapperClassName="w-32" className="h-8 text-sm">
                            <NativeSelectOption value="">Court: round default</NativeSelectOption>
                            {ctx.courts.map((ct) => (
                              <NativeSelectOption key={ct.id} value={ct.id}>
                                {ct.name}
                              </NativeSelectOption>
                            ))}
                          </NativeSelect>
                          <Input aria-label={`${m.label} start`} type="time" value={o.start ?? ""} onChange={(e) => setMatch(m.key, { start: e.target.value || undefined })} className="h-8 w-28" />
                          <Input
                            aria-label={`${m.label} minutes`}
                            type="number"
                            min={5}
                            max={600}
                            value={o.minutes ?? ""}
                            placeholder={rs.minutes ? `${rs.minutes} (round)` : b.minutes ? `${b.minutes} (stage)` : `${ctx.defaultMinutes ?? 50} (site)`}
                            onChange={(e) => setMatch(m.key, { minutes: e.target.value ? Number(e.target.value) : undefined })}
                            className="h-8 w-24"
                          />
                          <span className="text-xs text-muted-foreground">Ref</span>
                          <SourceSelect
                            value={refValue}
                            options={allOptions.filter((x) => !(x.src.kind === "result" && x.src.block === b.id && x.src.match === m.key))}
                            allowNone
                            noneLabel={
                              m.template.work && m.template.work.kind !== "seed"
                                ? `Default: ${m.template.work.kind === "loser" ? "Loser" : "Winner"} of ${ms.find((x) => x.template.key === (m.template.work as { key: string }).key)?.label ?? "feeder"}`
                                : "No ref"
                            }
                            onChange={(s) => setMatch(m.key, { ref: s ?? undefined })}
                            className="min-w-48"
                          />
                        </div>
                      </li>
                    );
                  })}
              </ul>
            </fieldset>
          );
        })}
      </Section>
    </>
  );
}
