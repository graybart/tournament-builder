import { notFound } from "next/navigation";
import { ChevronDown, Shuffle } from "lucide-react";
import { and, eq, inArray, or, gt, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { divisions, matches, teams, courts } from "@/db/schema";
import { getFormatView, type FormatView } from "@/db/formatView";
import { getDivisionContext } from "@/lib/division";
import { formatSets } from "@/engine/score";
import { EMPTY_PLAN } from "@/engine/plan";
import type { SwissStageConfig } from "@/engine/types";
import { formatTime } from "@/lib/time";
import { Flash, type FlashParams } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { Section } from "@/components/admin/bits";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Builder } from "./Builder";
import { discardDrawForm, drawForm, publishDrawForm, setPairsForm, startSwissForm } from "./actions";

export const dynamic = "force-dynamic";

type Stage = FormatView["stages"][number];

export default async function FormatPage({ params, searchParams }: { params: Promise<{ tid: string }>; searchParams: FlashParams }) {
  const [{ tid }, sp] = await Promise.all([params, searchParams]);
  const dctx = await getDivisionContext(Number(tid));
  const v = await getFormatView(Number(tid), dctx.current?.id ?? null);
  if (!v || !v.divisionId) notFound();
  const t = v.tournament;
  const [div] = await db.select().from(divisions).where(eq(divisions.id, v.divisionId));
  const courtRows = v.courts.map((c) => ({ id: c.id, name: c.name }));
  const divTeams = v.teams.map((x) => ({ id: x.id, name: x.name }));
  const seeds = v.teams.filter((x) => x.seed).length;
  const stageIds = v.stages.map((s) => s.id);
  const scored = stageIds.length
    ? (await db.select({ id: matches.id }).from(matches).where(and(inArray(matches.stageId, stageIds), or(sql`${matches.status} <> 'scheduled'`, sql`jsonb_array_length(${matches.sets}) > 0`))).limit(1)).length > 0
    : false;
  const nameOf = (id: number | null) => (id ? (v.allTeams.find((x) => x.id === id)?.name ?? "?") : "TBD");
  const hidden = (
    <>
      <input type="hidden" name="tid" value={t.id} />
      <input type="hidden" name="div" value={v.divisionId} />
    </>
  );
  const live = v.stages.filter((s) => s.type === "swiss" && (s.config as SwissStageConfig).pairing === "draw");
  const hasStages = v.stages.some((s) => s.type !== "pool") || v.matches.length > 0;
  void teams;
  void courts;
  void gt;

  return (
    <div className="flex flex-col gap-5">
      <Flash ok={sp.ok} error={sp.error} />
      <div>
        <h2 className="text-xl font-bold">Format builder</h2>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Lay out the day as rounds. Each round holds stages — pools, a Swiss, or brackets — and every team slot says where its team comes from: a division seed, a pool finish, a Swiss
          rank, or the winner or loser of a match. Switch views any time; they all edit the same plan. Save a draft whenever, then Build to put it on the schedule.
        </p>
      </div>

      <Builder
        key={JSON.stringify(div?.formatPlan ?? null)}
        tid={t.id}
        divisionId={v.divisionId}
        initial={div?.formatPlan ?? EMPTY_PLAN}
        built={div?.formatBuilt ?? null}
        hasStages={hasStages}
        locked={scored}
        ctx={{ courts: courtRows, teams: divTeams, seeds }}
      />

      {live.length > 0 && (
        <div className="flex flex-col gap-4">
          <h2 className="text-lg font-bold">Live: Swiss draws</h2>
          {live.map((s) => (
            <SwissPanel key={s.id} s={s} v={v} hidden={hidden} nameOf={nameOf} />
          ))}
        </div>
      )}
    </div>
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
                    <a href={`/admin/t/${v.tournament.id}/scores?match=${m.id}`} className="font-medium underline-offset-2 hover:underline">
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
      </Section>
    </section>
  );
}
