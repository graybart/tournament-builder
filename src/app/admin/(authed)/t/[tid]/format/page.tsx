import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronDown, Shuffle, TriangleAlert } from "lucide-react";
import { getFormatView, type FormatView } from "@/db/formatView";
import { GT_TIME_LABELS, GT_TIMES, type GtTimeKey } from "@/db/presets";
import { getDivisionContext } from "@/lib/division";
import { describeFormat } from "@/lib/formats";
import { encodeSlot, encodeSource } from "@/lib/slots";
import { formatSets } from "@/engine/score";
import { TIEBREAKER_LABELS, type BracketStageConfig, type SwissStageConfig } from "@/engine/types";
import { formatTime } from "@/lib/time";
import { Flash, type FlashParams } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { CheckItem, Section, SwitchRow } from "@/components/admin/bits";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { FormatFields, OptionSelect } from "./fields";
import {
  addBracketForm,
  addSwissForm,
  clearFormatForm,
  discardDrawForm,
  drawForm,
  gtClassicForm,
  publishDrawForm,
  saveBracketForm,
  saveSwissForm,
  setPairsForm,
  setRefForm,
  startSwissForm,
} from "./actions";

export const dynamic = "force-dynamic";

type Stage = FormatView["stages"][number];

export default async function FormatPage({ params, searchParams }: { params: Promise<{ tid: string }>; searchParams: FlashParams }) {
  const [{ tid }, sp] = await Promise.all([params, searchParams]);
  const dctx = await getDivisionContext(Number(tid));
  const v = await getFormatView(Number(tid), dctx.current?.id ?? null);
  if (!v) notFound();
  const t = v.tournament;
  const nameOf = (id: number | null) => (id ? (v.allTeams.find((x) => x.id === id)?.name ?? "?") : "TBD");
  const hidden = (
    <>
      <input type="hidden" name="tid" value={t.id} />
      {v.divisionId && <input type="hidden" name="div" value={v.divisionId} />}
    </>
  );
  const later = v.stages.filter((s) => s.type !== "pool");
  const seeded = v.teams.filter((x) => x.seed).length;

  return (
    <div className="flex flex-col gap-5">
      <Flash ok={sp.ok} error={sp.error} />

      <Section title="Format" description="How this division plays: stages in order, where every line comes from, and how each round is scored.">
        {v.stages.length === 0 ? (
          <p className="text-sm text-muted-foreground">No stages yet.</p>
        ) : (
          <ol className="flex flex-col divide-y rounded-lg border text-sm">
            {v.stages.map((s) => {
              const ms = v.matches.filter((m) => m.stageId === s.id);
              const done = ms.filter((m) => m.status === "final").length;
              return (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span className="flex items-center gap-2 font-semibold">
                    <Badge variant="outline" className="capitalize">
                      {s.type}
                    </Badge>
                    <a href={`#stage-${s.id}`} className="underline-offset-2 hover:underline">
                      {s.name}
                    </a>
                  </span>
                  <span className="text-muted-foreground">
                    {describeFormat(s.matchFormat)} · {done}/{ms.length} final
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </Section>

      <Section
        id="easy"
        title="Easy modes"
        description="Start from a ready-made format, then fine-tune anything below. Every line, ref, court and time stays editable."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border p-3 text-sm">
            <p className="font-semibold">Pools → brackets</p>
            <p className="text-muted-foreground">Snake teams into pools, then Gold/Silver brackets by finishing place.</p>
            <Button asChild variant="link" className="h-auto px-0">
              <Link href={`/admin/t/${t.id}/pools`}>Set up pools</Link>
            </Button>
          </div>
          <div className="rounded-lg border p-3 text-sm">
            <p className="font-semibold">Pools → Swiss → brackets</p>
            <p className="text-muted-foreground">Everyone plays pools, then Swiss rounds by record, then brackets from the Swiss order.</p>
            <Button asChild variant="link" className="h-auto px-0">
              <Link href={`/admin/t/${t.id}/brackets`}>Set up on Brackets</Link>
            </Button>
          </div>
        </div>
        <Collapsible defaultOpen={later.length === 0} className="rounded-lg border">
          <CollapsibleTrigger className="group flex w-full items-center justify-between gap-2 p-3 text-left">
            <span>
              <span className="block font-semibold">Split Swiss + pools (GT Classic)</span>
              <span className="block text-sm text-muted-foreground">
                24 teams on 6 courts. Seeds 1–16 play a 3-round record-group Swiss with draws on Ct 1–4; seeds 17–24 play two pools of 4 on Ct 5–6.
                Then a Silver play-in and Gold, Silver and Bronze brackets of 8.
              </span>
            </span>
            <ChevronDown className="size-4 shrink-0 transition-transform group-data-[state=open]:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent className="border-t p-3">
            <form action={gtClassicForm} className="flex flex-col gap-4">
              {hidden}
              {seeded < 24 && (
                <Alert variant="warning">
                  <TriangleAlert />
                  <AlertDescription>
                    {seeded} of 24 teams have a seed. Seed teams 1–24 on the <Link href={`/admin/t/${t.id}/teams`} className="underline">Teams</Link> tab first.
                  </AlertDescription>
                </Alert>
              )}
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-semibold">Courts</legend>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {["Ct 1 (Swiss)", "Ct 2 (Swiss)", "Ct 3 (Swiss)", "Ct 4 (Swiss)", "Ct 5 (Pool Y)", "Ct 6 (Pool X)"].map((label, i) => (
                    <div key={label} className="flex flex-col gap-1">
                      <Label htmlFor={`gt-court${i + 1}`} className="text-xs">
                        {label}
                      </Label>
                      <NativeSelect id={`gt-court${i + 1}`} name={`court${i + 1}`} defaultValue={v.courts[i]?.id ?? ""} className="h-9 text-sm">
                        {v.courts.map((c) => (
                          <NativeSelectOption key={c.id} value={c.id}>
                            {c.name}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </div>
                  ))}
                </div>
              </fieldset>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-semibold">Start times (earliest; matches can run late)</legend>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(Object.keys(GT_TIMES) as GtTimeKey[]).map((k) => (
                    <div key={k} className="flex flex-col gap-1">
                      <Label htmlFor={`gt-${k}`} className="text-xs">
                        {GT_TIME_LABELS[k]}
                      </Label>
                      <Input id={`gt-${k}`} name={`time_${k}`} type="time" defaultValue={GT_TIMES[k]} className="h-9" />
                    </div>
                  ))}
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="gt-every" className="text-xs">
                      Minutes between pool matches
                    </Label>
                    <Input id="gt-every" name="poolEvery" type="number" min={15} max={120} defaultValue={45} className="h-9" />
                  </div>
                </div>
              </fieldset>
              <SwitchRow id="gt-rematch" name="avoidRematches" defaultChecked label="Re-draw to avoid Swiss rematches" description="Draws stay random within each record group." />
              {later.length > 0 && (
                <SwitchRow id="gt-replace" name="replace" label="Replace this division’s current format" description="Only works while no match has a score." />
              )}
              <p className="text-xs text-muted-foreground">
                Scoring: Swiss R1–R2 best of 3 (25/25/15) from 4-4, cap 29 · R3 and play-in 1 set to 25 · pools 2 sets to 25 from 4-4, cap 29 · Gold QF best of 3
                from 4-4 · Silver/Bronze QF 1 set to 25 from 4-4 · semis and finals best of 3 from 4-4. Change any of it afterwards.
              </p>
              <SubmitButton className="self-start" pendingText="Building…" confirm={later.length ? "Replace the current format? All unplayed matches in this division are rebuilt." : undefined} confirmLabel="Replace">
                Build GT Classic format
              </SubmitButton>
            </form>
          </CollapsibleContent>
        </Collapsible>
      </Section>

      {v.stages
        .filter((s) => s.type === "swiss")
        .map((s) => (
          <SwissPanel key={s.id} s={s} v={v} hidden={hidden} nameOf={nameOf} />
        ))}

      {v.stages
        .filter((s) => s.type === "bracket")
        .map((s) => (
          <BracketPanel key={s.id} s={s} v={v} hidden={hidden} nameOf={nameOf} />
        ))}

      <Section id="add" title="Custom builder" description="Add stages one at a time. Lines start as placeholders; point each line at a seed, a pool place, a Swiss rank, a match result or a team.">
        <div className="grid gap-4 lg:grid-cols-2">
          <form action={addSwissForm} className="flex flex-col gap-3 rounded-lg border p-3">
            {hidden}
            <p className="font-semibold">Add a record-group Swiss</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Field id="as-name" label="Name">
                <Input id="as-name" name="name" defaultValue="Swiss" className="h-9" />
              </Field>
              <Field id="as-from" label="Seeds from">
                <Input id="as-from" name="from" type="number" min={1} defaultValue={1} className="h-9" />
              </Field>
              <Field id="as-to" label="to">
                <Input id="as-to" name="to" type="number" min={2} defaultValue={16} className="h-9" />
              </Field>
              <Field id="as-rounds" label="Rounds">
                <Input id="as-rounds" name="rounds" type="number" min={1} max={12} defaultValue={3} className="h-9" />
              </Field>
              <Field id="as-waves" label="Waves per round">
                <Input id="as-waves" name="waves" type="number" min={1} max={6} defaultValue={2} className="h-9" />
              </Field>
              <Field id="as-elim" label="Stop at losses (0 = never)">
                <Input id="as-elim" name="eliminate" type="number" min={0} max={9} defaultValue={2} className="h-9" />
              </Field>
              <Field id="as-r1" label="Round 1">
                <NativeSelect id="as-r1" name="round1" defaultValue="fold" className="h-9 text-sm">
                  <NativeSelectOption value="fold">Top half vs bottom half</NativeSelectOption>
                  <NativeSelectOption value="standings">1v2, 3v4…</NativeSelectOption>
                </NativeSelect>
              </Field>
              <Field id="as-rank" label="Final order">
                <NativeSelect id="as-rank" name="ranking" defaultValue="tiers" className="h-9 text-sm">
                  <NativeSelectOption value="tiers">Tiers (wins, top group)</NativeSelectOption>
                  <NativeSelectOption value="standings">Standings</NativeSelectOption>
                </NativeSelect>
              </Field>
            </div>
            <FormatFields prefix="f_" format={{ mode: "best_of", sets: 3, targets: [25, 25, 15], winBy: 2, startAt: 4, cap: 29 }} />
            <SubmitButton variant="outline" className="self-start">
              Add Swiss
            </SubmitButton>
          </form>
          <form action={addBracketForm} className="flex flex-col gap-3 rounded-lg border p-3">
            {hidden}
            <p className="font-semibold">Add a bracket</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Field id="ab-name" label="Name">
                <Input id="ab-name" name="name" defaultValue="Bracket" className="h-9" />
              </Field>
              <Field id="ab-lines" label="Lines (teams)">
                <Input id="ab-lines" name="lines" type="number" min={2} max={64} defaultValue={8} className="h-9" />
              </Field>
              <Field id="ab-rounds" label="Rounds to play (0 = all)">
                <Input id="ab-rounds" name="roundsToPlay" type="number" min={0} max={6} defaultValue={0} className="h-9" />
              </Field>
              <Field id="ab-src" label="Mainly fed by">
                <NativeSelect id="ab-src" name="source" className="h-9 text-sm">
                  {v.stages.map((s) => (
                    <NativeSelectOption key={s.id} value={s.id}>
                      {s.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            </div>
            <Label htmlFor="ab-third" className="flex min-h-10 items-center gap-2 font-normal">
              <Checkbox id="ab-third" name="thirdPlace" /> Third-place match
            </Label>
            <FormatFields prefix="f_" format={{ mode: "best_of", sets: 3, targets: [25, 25, 15], winBy: 2 }} />
            <SubmitButton variant="outline" className="self-start">
              Add bracket
            </SubmitButton>
          </form>
        </div>
      </Section>

      {later.length > 0 && (
        <Section tone="danger" title="Start over" description="Deletes every stage after pool play and the pool schedule in this division. Only works before any match has a score.">
          <form action={clearFormatForm}>
            {hidden}
            <SubmitButton variant="outline-destructive" confirm="Delete every stage after pool play, and the pool schedule?" confirmLabel="Delete">
              Remove this format
            </SubmitButton>
          </form>
        </Section>
      )}
    </div>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      {children}
    </div>
  );
}

function RefRow({ v, m, hidden, nameOf, anchor }: { v: FormatView; m: FormatView["matches"][number]; hidden: React.ReactNode; nameOf: (id: number | null) => string; anchor: string }) {
  return (
    <form action={setRefForm} className="flex flex-wrap items-center gap-2">
      {hidden}
      <input type="hidden" name="matchId" value={m.id} />
      <input type="hidden" name="anchor" value={anchor} />
      <Label htmlFor={`ref-${m.id}`} className="w-28 shrink-0 text-xs">
        {m.label ?? `M${m.number}`} ref
        <span className="block font-normal text-muted-foreground">{m.workTeamId ? nameOf(m.workTeamId) : "—"}</span>
      </Label>
      <OptionSelect id={`ref-${m.id}`} name="ref" options={v.refOptions.filter((o) => o.value !== `winner:${m.id}` && o.value !== `loser:${m.id}`)} defaultValue={encodeSource(m.workSource)} />
      <SubmitButton variant="outline" size="sm">
        Set
      </SubmitButton>
    </form>
  );
}

function SwissPanel({ s, v, hidden, nameOf }: { s: Stage; v: FormatView; hidden: React.ReactNode; nameOf: (id: number | null) => string }) {
  const cfg = s.config as SwissStageConfig;
  const ms = v.matches.filter((m) => m.stageId === s.id);
  const last = Math.max(0, ...ms.map((m) => m.round));
  const open = ms.filter((m) => m.status !== "final").length;
  const order = v.swiss.get(s.id);
  const draw = cfg.pendingDraw;
  const tz = v.tournament.timezone;
  const anchor = `stage-${s.id}`;
  const isDraw = cfg.pairing === "draw";
  const waveLabel = (round: number, i: number) => {
    const waves = cfg.roundConfigs?.[round - 1]?.waves ?? [];
    return waves.length ? waves[Math.min(i, waves.length - 1)]!.label : `Round ${round}`;
  };
  return (
    <section id={anchor}>
      <Section
        title={<span className="text-xl">{s.name}</span>}
        description={`${isDraw ? "Record-group Swiss with draws" : "Swiss by standings"} · round ${last} of ${cfg.rounds} scheduled${cfg.eliminateAtLosses ? ` · teams stop at ${cfg.eliminateAtLosses} losses` : ""}`}
      >
        {isDraw && last === 0 && (
          <form action={startSwissForm} className="flex flex-wrap items-center gap-3">
            {hidden}
            <input type="hidden" name="stageId" value={s.id} />
            <input type="hidden" name="anchor" value={anchor} />
            <SubmitButton>Start round 1</SubmitButton>
            <span className="text-sm text-muted-foreground">Pairs {cfg.round1 === "fold" ? "the top half against the bottom half" : "by seed"} and puts it on the schedule.</span>
          </form>
        )}

        {isDraw && last > 0 && last < cfg.rounds && !draw && (
          <form action={drawForm} className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed p-3">
            {hidden}
            <input type="hidden" name="stageId" value={s.id} />
            <input type="hidden" name="anchor" value={anchor} />
            <SubmitButton pendingText="Drawing…">
              <Shuffle /> Draw round {last + 1}
            </SubmitButton>
            {open > 0 ? (
              <Label htmlFor={`force-${s.id}`} className="flex min-h-10 items-center gap-2 font-normal text-warning">
                <Checkbox id={`force-${s.id}`} name="force" /> {open} match{open > 1 ? "es" : ""} of round {last} not final — draw anyway
              </Label>
            ) : (
              <span className="text-sm text-muted-foreground">Random pairs within each W-L group{cfg.avoidRematches === false ? "" : ", no rematches when possible"}.</span>
            )}
          </form>
        )}

        {draw && (
          <div className="flex flex-col gap-3 rounded-lg border border-gold/60 bg-gold-soft/30 p-3">
            <p className="font-semibold">Round {draw.round} draw — not published yet</p>
            <p className="text-sm text-muted-foreground">Change any pair to match the physical draw, re-draw a group, then publish to put the round on the schedule.</p>
            {draw.groups.map((g, gi) => (
              <form key={gi} action={setPairsForm} className="flex flex-col gap-2 rounded-md border bg-card p-3">
                {hidden}
                <input type="hidden" name="stageId" value={s.id} />
                <input type="hidden" name="group" value={gi} />
                <input type="hidden" name="pairs" value={g.pairs.length} />
                <input type="hidden" name="anchor" value={anchor} />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    {g.wins}-{g.losses} group → {waveLabel(draw.round, gi)}
                  </span>
                  {g.rematches > 0 ? <Badge variant="warning">{g.rematches} rematch{g.rematches > 1 ? "es" : ""}</Badge> : <Badge variant="success">No rematches</Badge>}
                </div>
                {g.pairs.map(([a, b], i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="w-6 text-muted-foreground">{i + 1}.</span>
                    {[a, b].map((team, side) => (
                      <NativeSelect key={side} aria-label={`Pair ${i + 1} team ${side + 1}`} name={`${side ? "b" : "a"}${i}`} defaultValue={team} wrapperClassName="min-w-0 flex-1 basis-36" className="h-9 text-sm">
                        {g.teamIds.map((id) => (
                          <NativeSelectOption key={id} value={id}>
                            {nameOf(id)}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    ))}
                  </div>
                ))}
                <div className="flex flex-wrap gap-2">
                  <SubmitButton variant="outline" size="sm">
                    Save pairs
                  </SubmitButton>
                  <SubmitButton variant="outline" size="sm" formAction={drawForm} pendingText="Drawing…">
                    <Shuffle /> Re-draw this group
                  </SubmitButton>
                </div>
              </form>
            ))}
            {draw.bye && <p className="text-sm">Bye: {nameOf(draw.bye)}</p>}
            <div className="flex flex-wrap gap-2">
              <form action={publishDrawForm}>
                {hidden}
                <input type="hidden" name="stageId" value={s.id} />
                <input type="hidden" name="anchor" value={anchor} />
                <SubmitButton>Publish round {draw.round}</SubmitButton>
              </form>
              <form action={discardDrawForm}>
                {hidden}
                <input type="hidden" name="stageId" value={s.id} />
                <input type="hidden" name="anchor" value={anchor} />
                <SubmitButton variant="outline-destructive">Discard draw</SubmitButton>
              </form>
            </div>
          </div>
        )}

        {Array.from({ length: last }, (_, i) => i + 1).map((r) => (
          <div key={r} className="flex flex-col gap-1">
            <h3 className="text-sm font-bold">Round {r}</h3>
            <ul className="flex flex-col divide-y rounded-lg border text-sm">
              {ms
                .filter((m) => m.round === r)
                .map((m) => (
                  <li key={m.id} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                    <a href={`/admin/t/${v.tournament.id}/scores/${m.id}`} className="font-medium underline-offset-2 hover:underline">
                      {m.label && <Badge variant="outline" className="mr-1.5">{m.label}</Badge>}
                      {nameOf(m.teamAId)} vs {nameOf(m.teamBId)}
                    </a>
                    <span className="text-muted-foreground">
                      {m.status === "final"
                        ? formatSets(m.sets)
                        : `${v.courts.find((c) => c.id === m.courtId)?.name ?? "No court"} · ${formatTime(m.notBefore ?? m.estStart, tz)}${m.workTeamId ? ` · ref ${nameOf(m.workTeamId)}` : ""}`}
                    </span>
                  </li>
                ))}
            </ul>
          </div>
        ))}

        {order && order.rows.length > 0 && last > 0 && (
          <Collapsible className="rounded-lg border">
            <CollapsibleTrigger className="group flex w-full items-center justify-between p-3 text-left text-sm font-semibold">
              {order.complete ? "Final order (feeds the brackets)" : "Current order (projected)"}
              <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" />
            </CollapsibleTrigger>
            <CollapsibleContent className="border-t">
              <ol className="flex flex-col divide-y text-sm">
                {order.rows.map((row, i) => (
                  <li key={row.teamId} className="flex flex-wrap justify-between gap-2 px-3 py-1.5">
                    <span>
                      <span className="inline-block w-7 text-muted-foreground">{i + 1}.</span>
                      {nameOf(row.teamId)}
                    </span>
                    <span className="text-muted-foreground">{order.notes.get(row.teamId) ?? `${row.wins}-${row.losses}`}</span>
                  </li>
                ))}
              </ol>
            </CollapsibleContent>
          </Collapsible>
        )}

        <Collapsible className="rounded-lg border">
          <CollapsibleTrigger className="group flex w-full items-center justify-between p-3 text-left text-sm font-semibold">
            Settings, waves, courts and refs
            <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent className="border-t p-3">
            <form action={saveSwissForm} className="flex flex-col gap-4">
              {hidden}
              <input type="hidden" name="stageId" value={s.id} />
              <input type="hidden" name="anchor" value={anchor} />
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Field id={`sw-rounds-${s.id}`} label="Rounds">
                  <Input id={`sw-rounds-${s.id}`} name="rounds" type="number" min={Math.max(1, last)} max={12} defaultValue={cfg.rounds} className="h-9" />
                </Field>
                <Field id={`sw-elim-${s.id}`} label="Stop at losses (0 = never)">
                  <Input id={`sw-elim-${s.id}`} name="eliminate" type="number" min={0} defaultValue={cfg.eliminateAtLosses ?? 0} className="h-9" />
                </Field>
                <Field id={`sw-rank-${s.id}`} label="Final order">
                  <NativeSelect id={`sw-rank-${s.id}`} name="ranking" defaultValue={cfg.ranking?.mode ?? "standings"} className="h-9 text-sm">
                    <NativeSelectOption value="tiers">Tiers: wins×10 +1 top group</NativeSelectOption>
                    <NativeSelectOption value="standings">Standings</NativeSelectOption>
                  </NativeSelect>
                </Field>
                <Field id={`sw-rtb-${s.id}`} label="Within a tier">
                  <Input id={`sw-rtb-${s.id}`} name="rankTiebreakers" defaultValue={(cfg.ranking?.tiebreakers ?? ["pointDiff", "setPct"]).join(", ")} className="h-9" />
                </Field>
              </div>
              <Field id={`sw-tb-${s.id}`} label={`Standings tiebreakers (${Object.keys(TIEBREAKER_LABELS).join(", ")})`}>
                <Input id={`sw-tb-${s.id}`} name="tiebreakers" defaultValue={cfg.tiebreakers.join(", ")} className="h-9" />
              </Field>
              <div className="grid gap-2 sm:grid-cols-2">
                <SwitchRow id={`sw-avoid-${s.id}`} name="avoidRematches" defaultChecked={cfg.avoidRematches ?? true} label="Avoid rematches in draws" />
                <SwitchRow id={`sw-sep-${s.id}`} name="separate" defaultChecked={!!cfg.ranking?.separateFinalOpponents} label="Keep #1 and its last opponent apart" description="Swap 3rd and 4th if #1’s last opponent finished 4th." />
              </div>
              {Array.from({ length: cfg.rounds }, (_, r) => {
                const rc = cfg.roundConfigs?.[r];
                const waves = rc?.waves?.length ? rc.waves : [{ label: `${r + 1}A` }];
                return (
                  <fieldset key={r} className="flex flex-col gap-3 rounded-lg border p-3">
                    <legend className="px-1 text-sm font-semibold">
                      Round {r + 1} {r < last && <span className="font-normal text-muted-foreground">(already drawn — changes apply to new rounds only)</span>}
                    </legend>
                    <Label htmlFor={`r${r}_own-${s.id}`} className="flex items-center gap-2 font-normal">
                      <Checkbox id={`r${r}_own-${s.id}`} name={`r${r}_own`} defaultChecked={!!rc?.format} /> Own scoring for this round
                    </Label>
                    <FormatFields prefix={`r${r}_f_`} format={rc?.format ?? s.matchFormat} />
                    <Field id={`r${r}_waves-${s.id}`} label="Waves (round 1: pairs alternate; later rounds: one per record group, fewest wins first)">
                      <Input id={`r${r}_waves-${s.id}`} name={`r${r}_waves`} type="number" min={1} max={6} defaultValue={waves.length} className="h-9 w-24" />
                    </Field>
                    {waves.map((w, wi) => {
                      const p = `r${r}w${wi}_`;
                      const refValue = w.refs?.kind === "wave" ? `wave:${w.refs.round}:${w.refs.wave}:${w.refs.result}` : (w.refs?.kind ?? "none");
                      return (
                        <div key={wi} className="flex flex-col gap-2 rounded-md bg-muted/50 p-2">
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                            <Field id={`${p}label-${s.id}`} label="Wave">
                              <Input id={`${p}label-${s.id}`} name={`${p}label`} defaultValue={w.label} className="h-9" />
                            </Field>
                            <Field id={`${p}start-${s.id}`} label="Not before">
                              <Input id={`${p}start-${s.id}`} name={`${p}start`} type="time" defaultValue={w.schedule?.start ?? ""} className="h-9" />
                            </Field>
                            <Field id={`${p}ref-${s.id}`} label="Refs">
                              <NativeSelect id={`${p}ref-${s.id}`} name={`${p}ref`} defaultValue={refValue} className="h-9 text-sm">
                                <NativeSelectOption value="none">No refs</NativeSelectOption>
                                {w.refs?.kind === "slots" && <NativeSelectOption value="slots">Fixed teams (set per match below)</NativeSelectOption>}
                                {Array.from({ length: r + 1 }, (_, rr) =>
                                  (cfg.roundConfigs?.[rr]?.waves ?? []).map((ow, owi) =>
                                    rr === r && owi >= wi
                                      ? null
                                      : (["winner", "loser"] as const).map((res) => (
                                          <NativeSelectOption key={`${rr}-${owi}-${res}`} value={`wave:${rr + 1}:${owi}:${res}`}>
                                            {res === "winner" ? "Winners" : "Losers"} of {ow.label}
                                          </NativeSelectOption>
                                        )),
                                  ),
                                )}
                              </NativeSelect>
                            </Field>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {v.courts.map((c) => (
                              <CheckItem key={c.id} id={`${p}c${c.id}-${s.id}`} name={`${p}courts`} value={c.id} label={c.name} defaultChecked={w.schedule?.courtIds?.includes(c.id)} />
                            ))}
                          </div>
                          {w.schedule?.courtIds && w.schedule.courtIds.length > 1 && (
                            <p className="text-xs text-muted-foreground">Court order: {w.schedule.courtIds.map((id) => v.courts.find((c) => c.id === id)?.name ?? "?").join(", ")} (match 1, 2, …)</p>
                          )}
                        </div>
                      );
                    })}
                  </fieldset>
                );
              })}
              <SubmitButton className="self-start">Save Swiss settings</SubmitButton>
            </form>
            {ms.length > 0 && (
              <div className="mt-4 flex flex-col gap-2">
                <p className="text-sm font-semibold">Refs per match</p>
                {ms.filter((m) => m.status !== "final").map((m) => (
                  <RefRow key={m.id} v={v} m={m} hidden={hidden} nameOf={nameOf} anchor={anchor} />
                ))}
              </div>
            )}
          </CollapsibleContent>
        </Collapsible>
      </Section>
    </section>
  );
}

function BracketPanel({ s, v, hidden, nameOf }: { s: Stage; v: FormatView; hidden: React.ReactNode; nameOf: (id: number | null) => string }) {
  const cfg = s.config as BracketStageConfig;
  const seeds = v.seeds.filter((x) => x.stageId === s.id);
  const ms = v.matches.filter((m) => m.stageId === s.id);
  const rounds = Math.max(0, ...ms.map((m) => m.round));
  const anchor = `stage-${s.id}`;
  const tz = v.tournament.timezone;
  return (
    <section id={anchor}>
      <Section
        title={<span className="text-xl">{s.name}</span>}
        description={`${seeds.length} lines · ${cfg.roundsToPlay ? `first ${cfg.roundsToPlay} round${cfg.roundsToPlay > 1 ? "s" : ""} only` : `${rounds} rounds`}${cfg.rematchGuard ? ` · rematch guard on lines ${cfg.rematchGuard.lines.join(", ")}` : ""}`}
      >
        <ul className="flex flex-col divide-y rounded-lg border text-sm">
          {ms.map((m) => (
            <li key={m.id} className="flex flex-wrap justify-between gap-2 px-3 py-2">
              <a href={`/admin/t/${v.tournament.id}/scores/${m.id}`} className="font-medium underline-offset-2 hover:underline">
                {m.label ? <Badge variant="outline" className="mr-1.5">{m.label}</Badge> : <span className="mr-1.5 text-muted-foreground">R{m.round}</span>}
                {nameOf(m.teamAId)} vs {nameOf(m.teamBId)}
              </a>
              <span className="text-muted-foreground">
                {m.status === "final"
                  ? formatSets(m.sets)
                  : `${v.courts.find((c) => c.id === m.courtId)?.name ?? "No court"} · ${formatTime(m.notBefore ?? m.estStart, tz)} · ${describeFormat(m.matchFormat ?? s.matchFormat)}${m.workTeamId ? ` · ref ${nameOf(m.workTeamId)}` : ""}`}
              </span>
            </li>
          ))}
        </ul>
        {cfg.seeding === "fixed" ? (
          <Collapsible className="rounded-lg border">
            <CollapsibleTrigger className="group flex w-full items-center justify-between p-3 text-left text-sm font-semibold">
              Lines, rematch guard and scoring
              <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" />
            </CollapsibleTrigger>
            <CollapsibleContent className="border-t p-3">
              <form action={saveBracketForm} className="flex flex-col gap-3">
                {hidden}
                <input type="hidden" name="stageId" value={s.id} />
                <input type="hidden" name="anchor" value={anchor} />
                <ol className="flex flex-col gap-2">
                  {seeds.map((row) => (
                    <li key={row.seed} className="flex flex-wrap items-center gap-2 text-sm">
                      <Label htmlFor={`line-${s.id}-${row.seed}`} className="w-40 shrink-0">
                        Line {row.seed}
                        <span className="block font-normal text-muted-foreground">{row.teamId ? nameOf(row.teamId) : "not decided"}</span>
                      </Label>
                      <OptionSelect id={`line-${s.id}-${row.seed}`} name={`line${row.seed}`} options={v.slotOptions.filter((o) => !ms.some((m) => o.value.startsWith(`result:${m.id}:`)))} defaultValue={row.slot ? encodeSlot(row.slot) : ""} currentLabel={row.label} />
                    </li>
                  ))}
                </ol>
                <div className="grid grid-cols-2 gap-2">
                  <Field id={`guard-${s.id}`} label="Rematch guard: lines that may move (e.g. 5, 6)">
                    <Input id={`guard-${s.id}`} name="guardLines" defaultValue={cfg.rematchGuard?.lines.join(", ") ?? ""} className="h-9" />
                  </Field>
                  <Field id={`gscope-${s.id}`} label="Avoid first-round pairs that…">
                    <NativeSelect id={`gscope-${s.id}`} name="guardScope" defaultValue={cfg.rematchGuard?.scope ?? "previous"} className="h-9 text-sm">
                      <NativeSelectOption value="previous">already played each other</NativeSelectOption>
                      <NativeSelectOption value="pool">were in the same pool</NativeSelectOption>
                    </NativeSelect>
                  </Field>
                </div>
                {Array.from({ length: rounds }, (_, i) => (
                  <fieldset key={i} className="flex flex-col gap-2 rounded-lg border p-3">
                    <legend className="px-1 text-sm font-semibold">Round {i + 1} scoring</legend>
                    <Label htmlFor={`fr${i}-${s.id}`} className="flex items-center gap-2 font-normal">
                      <Checkbox id={`fr${i}-${s.id}`} name={`fr${i}_own`} defaultChecked={!!cfg.roundFormats?.[i]} /> Own scoring (default: {describeFormat(s.matchFormat)})
                    </Label>
                    <FormatFields prefix={`fr${i}_`} format={cfg.roundFormats?.[i] ?? s.matchFormat} />
                  </fieldset>
                ))}
                <SubmitButton className="self-start">Save {s.name}</SubmitButton>
              </form>
              <div className="mt-4 flex flex-col gap-2">
                <p className="text-sm font-semibold">Refs per match</p>
                {ms.filter((m) => m.status !== "final").map((m) => (
                  <RefRow key={m.id} v={v} m={m} hidden={hidden} nameOf={nameOf} anchor={anchor} />
                ))}
                <p className="text-xs text-muted-foreground">
                  Courts and start times: move matches on the <Link href={`/admin/t/${v.tournament.id}/schedule`} className="underline">Schedule</Link> tab.
                </p>
              </div>
            </CollapsibleContent>
          </Collapsible>
        ) : (
          <p className="text-sm text-muted-foreground">Ranked bracket — manage seeds on the Brackets tab.</p>
        )}
      </Section>
    </section>
  );
}
