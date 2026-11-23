import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { getBracketsView } from "@/db/queries";
import { Flash, type FlashParams } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { BracketView } from "@/components/BracketView";
import { StandingsTable } from "@/components/StandingsTable";
import { buildBracketRounds } from "@/lib/bracketView";
import { formatSets } from "@/engine/score";
import { ordinal } from "@/engine/seeding";
import { formatTime } from "@/lib/time";
import type { BracketStageConfig, SwissStageConfig } from "@/engine/types";
import { CreateBracketForm } from "./CreateBracketForm";
import { getDivisionContext } from "@/lib/division";
import { encodeSlot } from "@/lib/slots";
import { ChevronDown, Pin, TriangleAlert } from "lucide-react";
import { Section } from "@/components/admin/bits";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Separator } from "@/components/ui/separator";
import {
  createSwissForm,
  setSlotForm,
  deleteStageForm,
  deleteSwissRoundForm,
  reseedForm,
  reseedSwissForm,
  reviewForm,
  setSeedForm,
  swissRoundForm,
  unpinForm,
} from "./actions";

export const dynamic = "force-dynamic";

export default async function BracketsPage({ params, searchParams }: { params: Promise<{ tid: string }>; searchParams: FlashParams }) {
  const [{ tid }, sp] = await Promise.all([params, searchParams]);
  const dctx = await getDivisionContext(Number(tid));
  const data = await getBracketsView(Number(tid), dctx.current?.id);
  if (!data) notFound();
  const { tournament: t, poolStage, views } = data;
  const tz = t.timezone;
  const teamName = new Map(data.teams.map((x) => [x.id, x.name]));
  const nameOf = (id: number) => teamName.get(id) ?? "?";
  const courtName = (id: number | null) => data.courts.find((c) => c.id === id)?.name ?? "No court";
  const swiss = views.find((v) => v.stage.type === "swiss");
  const brackets = views.filter((v) => v.stage.type === "bracket");
  const wantsSwiss = t.settings.format === "pool_swiss_bracket";
  const sources = [
    ...(poolStage ? [{ id: poolStage.id, name: poolStage.name, type: "pool" as const }] : []),
    ...(swiss ? [{ id: swiss.stage.id, name: swiss.stage.name, type: "swiss" as const }] : []),
  ];
  // Suggest the next bracket's places: right after the last one fed by the same source.
  const lastTo = Math.max(0, ...brackets.map((b) => (b.stage.config as BracketStageConfig).entry.to));
  const names = ["Gold", "Silver", "Bronze", "Copper"];
  const swissCount = swiss?.seeds.length ?? 0;
  /** Places a fixed line can be tied to, for this bracket's source. */
  const slotOptions = (cfg: BracketStageConfig): { value: string; label: string }[] => {
    if (cfg.sourceStageId === poolStage?.id) {
      const maxSize = Math.max(0, ...data.pools.map((p) => p.size));
      const out: { value: string; label: string }[] = [];
      for (let place = 1; place <= maxSize; place++) {
        for (const p of data.pools) {
          if (p.size >= place) out.push({ value: encodeSlot({ kind: "place", poolId: p.id, place }), label: `${ordinal(place)} ${p.name}` });
        }
      }
      if (t.settings.advanceBestThirds) {
        for (let place = 2; place <= maxSize; place++) {
          for (let r = 1; r <= data.pools.length; r++) {
            out.push({ value: encodeSlot({ kind: "bestOf", place, rank: r }), label: `Best ${ordinal(place)} #${r}` });
          }
        }
      }
      return out;
    }
    return Array.from({ length: swissCount }, (_, i) => ({
      value: encodeSlot({ kind: "rank", place: i + 1 }),
      label: `${ordinal(i + 1)} ${swiss?.stage.name ?? "Swiss"}`,
    }));
  };
  const suggestion = { name: names[brackets.length] ?? `Bracket ${brackets.length + 1}`, from: lastTo + 1, to: lastTo + 2 };

  return (
    <div className="flex flex-col gap-5">
      <Flash ok={sp.ok} error={sp.error} />

      {wantsSwiss && !swiss && (
        <form action={createSwissForm}>
          <Section
            title="Set up Swiss rounds"
            description="Every team plays the same number of Swiss rounds after pools, paired with teams on the same record. The starting order comes from pool results."
          >
            <input type="hidden" name="tid" value={t.id} />
            {dctx.current && <input type="hidden" name="div" value={dctx.current.id} />}
            <div className="grid grid-cols-2 gap-3">
              <Field className="gap-1.5">
                <FieldLabel htmlFor="s-rounds">Rounds</FieldLabel>
                <Input id="s-rounds" name="rounds" type="number" min={1} max={10} defaultValue={3} />
              </Field>
              <Field className="gap-1.5">
                <FieldLabel htmlFor="s-format">Match format</FieldLabel>
                <NativeSelect id="s-format" name="format" defaultValue="two25">
                  <NativeSelectOption value="two25">2 sets to 25</NativeSelectOption>
                  <NativeSelectOption value="bo3">Best of 3 (25, 25, 15)</NativeSelectOption>
                  <NativeSelectOption value="one25">1 set to 25</NativeSelectOption>
                </NativeSelect>
              </Field>
            </div>
            <SubmitButton className="self-start">Create Swiss stage</SubmitButton>
          </Section>
        </form>
      )}

      {swiss && <SwissSection data={swiss} tid={t.id} nameOf={nameOf} courtName={courtName} tz={tz} />}

      {brackets.map((b) => {
        const cfg = b.stage.config as BracketStageConfig;
        const started = b.matches.some((m) => m.status !== "scheduled" || m.sets.length > 0);
        const rounds = buildBracketRounds(b.matches, b.stage.matchFormat, b.seeds, nameOf, courtName, tz);
        const flagged = b.matches.filter((m) => m.needsReview);
        const pinned = b.matches.filter((m) => m.overrides.teams);
        const drift = started ? b.seeds.filter((s) => s.source === "auto" && b.computed?.seeds[s.seed - 1] && b.computed.seeds[s.seed - 1]!.teamId !== s.teamId) : [];
        const seededTeams = b.seeds.map((s) => s.teamId).filter(Boolean);
        const dupes = seededTeams.filter((id, i) => seededTeams.indexOf(id) !== i);
        const sourceName = data.stages.find((s) => s.id === cfg.sourceStageId)?.name ?? "?";
        const anchor = <input type="hidden" name="anchor" value={`b-${b.stage.id}`} />;
        return (
          <section key={b.stage.id} id={`b-${b.stage.id}`}>
            <Section
              id={`bh-${b.stage.id}`}
              title={<span className="text-xl">{b.stage.name}</span>}
              description={
                <>
                  {b.seeds.length} teams · {ordinal(cfg.entry.from)}
                  {cfg.entry.to !== cfg.entry.from ? `–${ordinal(cfg.entry.to)}` : ""} from {sourceName}
                  {cfg.entry.bestOfNext && t.settings.advanceBestThirds ? ` + best ${cfg.entry.bestOfNext}` : ""} · {cfg.seeding === "fixed" ? "fixed slots" : "ranked across pools"}
                </>
              }
            >
              {!started && (
                <p className="rounded-lg bg-muted px-3 py-2 text-sm">
                  {b.computed?.complete
                    ? "Seeds are set from final standings. They’ll keep following standings (e.g. corrections) until the first bracket match starts."
                    : "Projected: seeds follow the live standings until the first bracket match starts. Hand-set seeds stay put."}
                </p>
              )}

              {flagged.length > 0 && (
                <Alert variant="warning">
                  <TriangleAlert />
                  <AlertTitle>
                    {flagged.length} match{flagged.length === 1 ? "" : "es"} need review
                  </AlertTitle>
                  <AlertDescription className="flex w-full flex-col gap-3 text-foreground">
                    {flagged.map((m) => (
                      <div key={m.id} className="flex flex-col gap-2">
                        <p>
                          <strong>M{m.number}</strong> was played as {m.teamAId ? nameOf(m.teamAId) : "TBD"} vs {m.teamBId ? nameOf(m.teamBId) : "TBD"} ({formatSets(m.sets) || m.status}).{" "}
                          {m.reviewReason}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <form action={reviewForm}>
                            <input type="hidden" name="tid" value={t.id} />
                            <input type="hidden" name="matchId" value={m.id} />
                            <input type="hidden" name="action" value="accept" />
                            {anchor}
                            <SubmitButton variant="outline-destructive" size="sm" confirm={`Clear M${m.number}’s scores so the correct teams can play it?`} confirmLabel="Clear scores">
                              Clear scores, use correct teams
                            </SubmitButton>
                          </form>
                          <form action={reviewForm}>
                            <input type="hidden" name="tid" value={t.id} />
                            <input type="hidden" name="matchId" value={m.id} />
                            <input type="hidden" name="action" value="keep" />
                            {anchor}
                            <SubmitButton variant="outline" size="sm">
                              Keep as played
                            </SubmitButton>
                          </form>
                        </div>
                      </div>
                    ))}
                  </AlertDescription>
                </Alert>
              )}

              {drift.length > 0 && (
                <form action={reseedForm}>
                  <Alert variant="warning">
                    <TriangleAlert />
                    <AlertTitle>Standings changed after this bracket started</AlertTitle>
                    <AlertDescription className="flex w-full flex-col gap-2 text-foreground">
                      <ul>
                        {drift.map((s) => (
                          <li key={s.seed}>
                            Seed {s.seed}: now {b.computed!.seeds[s.seed - 1]!.teamId ? nameOf(b.computed!.seeds[s.seed - 1]!.teamId!) : "empty"} (currently {s.teamId ? nameOf(s.teamId) : "empty"})
                          </li>
                        ))}
                      </ul>
                      <input type="hidden" name="tid" value={t.id} />
                      <input type="hidden" name="stageId" value={b.stage.id} />
                      {anchor}
                      <SubmitButton size="sm" confirm="Apply the new seeds? Unplayed matches update; played ones get flagged for review." confirmLabel="Apply new seeds">
                        Apply new seeds
                      </SubmitButton>
                    </AlertDescription>
                  </Alert>
                </form>
              )}

              <BracketView rounds={rounds} hrefBase={`/admin/t/${t.id}/scores`} label={b.stage.name} />

              <Collapsible className="rounded-lg border">
                <CollapsibleTrigger className="group flex min-h-12 w-full items-center justify-between gap-2 px-3 font-semibold">
                  Seeds ({b.seeds.length}) — view or set by hand
                  <ChevronDown className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
                </CollapsibleTrigger>
                <CollapsibleContent className="flex flex-col gap-3 border-t p-3">
                  {cfg.seeding === "fixed" && (
                    <p className="text-sm text-muted-foreground">
                      Each line is tied to a finishing place, so teams can see where they’ll go before pools finish. Change a line’s place (picking one another line has swaps them), or set a
                      team by hand to override.
                    </p>
                  )}
                  {dupes.length > 0 && <p className="text-sm font-medium text-destructive">A team holds more than one seed: {[...new Set(dupes)].map((id) => nameOf(id!)).join(", ")}.</p>}
                  <ol className="flex flex-col gap-2">
                    {b.seeds.map((s) => (
                      <li key={s.seed} className="flex flex-col gap-2 rounded-lg border bg-card p-2.5">
                        <form action={setSeedForm} className="flex flex-wrap items-center gap-2">
                          <input type="hidden" name="tid" value={t.id} />
                          <input type="hidden" name="stageId" value={b.stage.id} />
                          <input type="hidden" name="seed" value={s.seed} />
                          {anchor}
                          <span className="w-8 font-bold tabular-nums">#{s.seed}</span>
                          <span className="w-28 text-sm text-muted-foreground">{s.label}</span>
                          <NativeSelect
                            aria-label={`Team for seed ${s.seed}`}
                            id={`seed-${b.stage.id}-${s.seed}`}
                            name="teamId"
                            defaultValue={s.teamId ?? ""}
                            wrapperClassName="min-w-0 flex-1 basis-40"
                            className="h-9 text-sm"
                          >
                            <NativeSelectOption value="">— empty —</NativeSelectOption>
                            {data.teams.map((tm) => (
                              <NativeSelectOption key={tm.id} value={tm.id}>
                                {tm.name}
                              </NativeSelectOption>
                            ))}
                          </NativeSelect>
                          <SubmitButton variant="outline" size="sm" pendingText="Saving…">
                            Set
                          </SubmitButton>
                          {s.source === "manual" && <Badge className="bg-link text-white">Hand-set</Badge>}
                        </form>
                        {cfg.seeding === "fixed" && slotOptions(cfg).some((o) => o.value === (s.slot ? encodeSlot(s.slot) : "")) && (
                          <form action={setSlotForm} className="flex flex-wrap items-center gap-2 pl-10">
                            <input type="hidden" name="tid" value={t.id} />
                            <input type="hidden" name="stageId" value={b.stage.id} />
                            <input type="hidden" name="seed" value={s.seed} />
                            {anchor}
                            <Label className="text-xs" htmlFor={`slot-${b.stage.id}-${s.seed}`}>
                              Tied to
                            </Label>
                            <NativeSelect
                              id={`slot-${b.stage.id}-${s.seed}`}
                              name="slot"
                              defaultValue={s.slot ? encodeSlot(s.slot) : ""}
                              wrapperClassName="min-w-0 flex-1 basis-32"
                              className="h-9 text-sm"
                            >
                              {slotOptions(cfg).map((o) => (
                                <NativeSelectOption key={o.value} value={o.value}>
                                  {o.label}
                                </NativeSelectOption>
                              ))}
                            </NativeSelect>
                            <SubmitButton variant="outline" size="sm" pendingText="Saving…">
                              Change
                            </SubmitButton>
                          </form>
                        )}
                        {s.note && <p className="text-xs text-muted-foreground">{s.note}</p>}
                      </li>
                    ))}
                  </ol>
                  <div className="flex flex-wrap gap-2">
                    <form action={reseedForm}>
                      <input type="hidden" name="tid" value={t.id} />
                      <input type="hidden" name="stageId" value={b.stage.id} />
                      {anchor}
                      <SubmitButton variant="outline" size="sm">
                        Re-seed from standings (keep hand-set)
                      </SubmitButton>
                    </form>
                    <form action={reseedForm}>
                      <input type="hidden" name="tid" value={t.id} />
                      <input type="hidden" name="stageId" value={b.stage.id} />
                      <input type="hidden" name="reset" value="1" />
                      {anchor}
                      <SubmitButton variant="outline-destructive" size="sm" confirm="Discard every hand-set seed and use standings?" confirmLabel="Reset seeds">
                        Reset all seeds
                      </SubmitButton>
                    </form>
                  </div>
                </CollapsibleContent>
              </Collapsible>

              {pinned.length > 0 && (
                <div className="flex flex-col gap-2 text-sm">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <Pin className="size-4" /> Hand-pinned teams
                  </span>
                  {pinned.map((m) => (
                    <form key={m.id} action={unpinForm} className="flex flex-wrap items-center gap-2">
                      <input type="hidden" name="tid" value={t.id} />
                      <input type="hidden" name="matchId" value={m.id} />
                      {anchor}
                      <span>M{m.number} won’t follow the bracket automatically.</span>
                      <SubmitButton variant="outline" size="sm">
                        Make automatic
                      </SubmitButton>
                    </form>
                  ))}
                </div>
              )}

              <Separator />
              <form action={deleteStageForm} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="tid" value={t.id} />
                <input type="hidden" name="stageId" value={b.stage.id} />
                <SubmitButton variant="outline-destructive" size="sm" confirm={`Delete ${b.stage.name} and its matches?`} confirmLabel="Delete bracket" disabled={started}>
                  Delete bracket
                </SubmitButton>
                {started && <span className="text-sm text-muted-foreground">Clear its scores to delete.</span>}
              </form>
            </Section>
          </section>
        );
      })}

      {sources.length > 0 && (
        <CreateBracketForm
          tid={t.id}
          sources={sources}
          poolSizes={data.poolSizes}
          swissTeams={swiss?.seeds.length ?? 0}
          bestOfNextEnabled={t.settings.advanceBestThirds}
          poolNames={data.pools.map((p) => p.name)}
          suggestion={suggestion}
        />
      )}
    </div>
  );
}

function SwissSection({
  data,
  tid,
  nameOf,
  courtName,
  tz,
}: {
  data: NonNullable<Awaited<ReturnType<typeof getBracketsView>>>["views"][number];
  tid: number;
  nameOf: (id: number) => string;
  courtName: (id: number | null) => string;
  tz: string;
}) {
  const cfg = data.stage.config as SwissStageConfig;
  const roundsPlayed = Math.max(0, ...data.matches.map((m) => m.round));
  const anchor = <input type="hidden" name="anchor" value="swiss" />;
  return (
    <section id="swiss">
      <Section id="swiss-h" title={<span className="text-xl">{data.stage.name}</span>} description={`Round ${roundsPlayed} of ${cfg.rounds} scheduled`}>
        {data.swissRows && data.swissRows.length > 0 && (
          <StandingsTable rows={data.swissRows} nameOf={nameOf} caption="Swiss standings" showSplits={data.stage.matchFormat.mode === "fixed_sets"} />
        )}
        {Array.from({ length: roundsPlayed }, (_, i) => i + 1).map((r) => (
          <div key={r} className="flex flex-col gap-1">
            <h3 className="text-sm font-bold">Round {r}</h3>
            <ul className="flex flex-col divide-y rounded-lg border text-sm">
              {data.matches
                .filter((m) => m.round === r)
                .map((m) => (
                  <li key={m.id} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                    <a href={`/admin/t/${tid}/scores?match=${m.id}`} className="font-medium underline-offset-2 hover:underline">
                      {m.label ?? `M${m.number}`}: {m.teamAId ? nameOf(m.teamAId) : "TBD"} vs {m.teamBId ? nameOf(m.teamBId) : "TBD"}
                    </a>
                    <span className="text-muted-foreground">{m.status === "final" ? formatSets(m.sets) : `${courtName(m.courtId)} · ${formatTime(m.estStart, tz)}`}</span>
                  </li>
                ))}
              {cfg.byes?.[r - 1] ? <li className="px-3 py-2 text-muted-foreground italic">Bye: {nameOf(cfg.byes[r - 1]!)}</li> : null}
            </ul>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-3">
          {cfg.pairing === "draw" && (
            <Button asChild variant="outline">
              <Link href={`/admin/t/${tid}/format#stage-${data.stage.id}`}>Run the draw on the Format tab</Link>
            </Button>
          )}
          {cfg.pairing !== "draw" && roundsPlayed < cfg.rounds && (
            <form action={swissRoundForm} className="flex flex-wrap items-center gap-3">
              <input type="hidden" name="tid" value={tid} />
              <input type="hidden" name="stageId" value={data.stage.id} />
              {anchor}
              <SubmitButton pendingText="Pairing…">Generate round {roundsPlayed + 1}</SubmitButton>
              <Label htmlFor="swiss-force" className="flex min-h-10 items-center gap-2 font-normal">
                <Checkbox id="swiss-force" name="force" /> even if earlier matches aren’t final
              </Label>
            </form>
          )}
          {roundsPlayed > 0 && (
            <form action={deleteSwissRoundForm}>
              <input type="hidden" name="tid" value={tid} />
              <input type="hidden" name="stageId" value={data.stage.id} />
              {anchor}
              <SubmitButton variant="outline-destructive" size="sm" confirm={`Delete round ${roundsPlayed}? Only possible before it has scores.`} confirmLabel="Delete round">
                Delete round {roundsPlayed}
              </SubmitButton>
            </form>
          )}
          {roundsPlayed === 0 && cfg.pairing !== "draw" && (
            <form action={reseedSwissForm}>
              <input type="hidden" name="tid" value={tid} />
              <input type="hidden" name="stageId" value={data.stage.id} />
              {anchor}
              <SubmitButton variant="outline" size="sm">
                Refresh starting order from pools
              </SubmitButton>
            </form>
          )}
          <form action={deleteStageForm}>
            <input type="hidden" name="tid" value={tid} />
            <input type="hidden" name="stageId" value={data.stage.id} />
            <SubmitButton variant="outline-destructive" size="sm" confirm="Delete the Swiss stage and its matches?" confirmLabel="Delete Swiss stage">
              Delete Swiss stage
            </SubmitButton>
          </form>
        </div>
      </Section>
    </section>
  );
}
