// Running-the-day controls for built stages, shown in each stage's "Live" tab of the builder.
import { ChevronDown, Shuffle, TriangleAlert } from "lucide-react";
import type { FormatView } from "@/db/formatView";
import { formatSets } from "@/engine/score";
import type { BracketStageConfig, SwissStageConfig } from "@/engine/types";
import { formatTime } from "@/lib/time";
import { SubmitButton } from "@/components/SubmitButton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { waveOfGroups } from "@/engine/swissDraw";
import {
  autoLinesForm,
  discardDrawForm,
  drawForm,
  publishDrawForm,
  reviewForm,
  setLineTeamForm,
  setPairsForm,
  startSwissForm,
  unpinForm,
} from "./actions";

type Stage = FormatView["stages"][number];
type Match = FormatView["matches"][number];

interface LiveProps {
  s: Stage;
  v: FormatView;
  /** Hidden fields every form needs (tournament, division, which panel to reopen). */
  hidden: React.ReactNode;
  nameOf: (id: number | null) => string;
  /** What open sides wait on ("Winner of M39"), by match id. */
  openSides?: Map<number, { a?: string; b?: string; work?: string }>;
}

function MatchList({ v, ms, nameOf, openSides }: { v: FormatView; ms: Match[]; nameOf: (id: number | null) => string; openSides?: LiveProps["openSides"] }) {
  const tz = v.tournament.timezone;
  const side = (m: Match, k: "a" | "b") => {
    const id = k === "a" ? m.teamAId : m.teamBId;
    return id ? nameOf(id) : <span className="text-muted-foreground italic">{openSides?.get(m.id)?.[k] ?? "Not set"}</span>;
  };
  const work = (m: Match) => (m.workTeamId ? nameOf(m.workTeamId) : openSides?.get(m.id)?.work);
  return (
    <ul className="flex flex-col divide-y rounded-lg border text-sm">
      {ms.map((m) => (
        <li key={m.id} className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 px-3 py-2">
          <a href={`/admin/t/${v.tournament.id}/scores?match=${m.id}`} className="font-medium underline-offset-2 hover:underline">
            <Badge variant="outline" className="mr-1.5">
              {m.label ?? `M${m.number}`}
            </Badge>
            {side(m, "a")} vs {side(m, "b")}
          </a>
          <span className="text-muted-foreground">
            {m.status === "final"
              ? formatSets(m.sets)
              : `${v.courts.find((c) => c.id === m.courtId)?.name ?? "No court"} · ${formatTime(m.notBefore ?? m.estStart, tz)}${work(m) ? ` · ref ${work(m)}` : ""}`}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** What needs the organizer in a Swiss right now (for the badge on the stage). */
export function swissAlert(s: Stage, v: FormatView): string | undefined {
  const cfg = s.config as SwissStageConfig;
  const ms = v.matches.filter((m) => m.stageId === s.id);
  const last = Math.max(0, ...ms.map((m) => m.round));
  if (cfg.pendingDraw) return `Round ${cfg.pendingDraw.round} draw waiting to be published`;
  if (last > 0 && last < cfg.rounds && ms.every((m) => m.status === "final")) return `Round ${last + 1} is ready to draw`;
  return undefined;
}

export function SwissLive({ s, v, hidden, nameOf, openSides }: LiveProps) {
  const cfg = s.config as SwissStageConfig;
  const ms = v.matches.filter((m) => m.stageId === s.id);
  const last = Math.max(0, ...ms.map((m) => m.round));
  const open = ms.filter((m) => m.status !== "final").length;
  const order = v.swiss.get(s.id);
  const draw = cfg.pendingDraw;
  const waves = draw ? (cfg.roundConfigs?.[draw.round - 1]?.waves ?? []) : [];
  const waveOf = draw ? waveOfGroups(waves, draw.groups) : [];
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Round {last} of {cfg.rounds} on the schedule{cfg.eliminateAtLosses ? ` · teams stop at ${cfg.eliminateAtLosses} losses` : ""}.
      </p>
      {last === 0 && (
        <form action={startSwissForm} className="flex flex-wrap items-center gap-3">
          {hidden}
          <input type="hidden" name="stageId" value={s.id} />
          <SubmitButton>Start round 1</SubmitButton>
          <span className="text-sm text-muted-foreground">Uses the entry order and puts round 1 on the schedule.</span>
        </form>
      )}

      {last > 0 && last < cfg.rounds && !draw && (
        <form action={drawForm} className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed p-3">
          {hidden}
          <input type="hidden" name="stageId" value={s.id} />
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
          <p className="text-sm text-muted-foreground">Change any pair to match the physical draw, or re-draw a group. Publish puts the round on the schedule.</p>
          {draw.groups.map((g, gi) => {
            const wave = waves[waveOf[gi] ?? 0];
            return (
              <form key={gi} action={setPairsForm} className="flex flex-col gap-2 rounded-md border bg-card p-3">
                {hidden}
                <input type="hidden" name="stageId" value={s.id} />
                <input type="hidden" name="group" value={gi} />
                <input type="hidden" name="pairs" value={g.pairs.length} />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    {g.wins}-{g.losses} group → {wave?.label ?? `Round ${draw.round}`}
                    {wave?.schedule?.start && <span className="font-normal text-muted-foreground"> · {wave.schedule.start}</span>}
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
            );
          })}
          {draw.bye && <p className="text-sm">Bye: {nameOf(draw.bye)}</p>}
          <div className="flex flex-wrap gap-2">
            <form action={publishDrawForm}>
              {hidden}
              <input type="hidden" name="stageId" value={s.id} />
              <SubmitButton>Publish round {draw.round}</SubmitButton>
            </form>
            <form action={discardDrawForm}>
              {hidden}
              <input type="hidden" name="stageId" value={s.id} />
              <SubmitButton variant="outline-destructive">Discard draw</SubmitButton>
            </form>
          </div>
        </div>
      )}

      {Array.from({ length: last }, (_, i) => i + 1).map((r) => (
        <div key={r} className="flex flex-col gap-1">
          <h3 className="text-sm font-bold">Round {r}</h3>
          <MatchList v={v} ms={ms.filter((m) => m.round === r)} nameOf={nameOf} openSides={openSides} />
        </div>
      ))}

      {order && order.rows.length > 0 && last > 0 && (
        <Collapsible className="rounded-lg border">
          <CollapsibleTrigger className="group flex w-full items-center justify-between p-3 text-left text-sm font-semibold">
            {order.complete ? "Final order (feeds later stages)" : "Current order (not final yet)"}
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
    </div>
  );
}

/** What needs the organizer in a bracket right now. */
export function bracketAlert(s: Stage, v: FormatView): string | undefined {
  const n = v.matches.filter((m) => m.stageId === s.id && m.needsReview).length;
  return n ? `${n} match${n > 1 ? "es" : ""} to review` : undefined;
}

export function BracketLive({ s, v, hidden, nameOf, openSides }: LiveProps) {
  const cfg = s.config as BracketStageConfig;
  const seeds = v.seeds.filter((x) => x.stageId === s.id);
  const ms = v.matches.filter((m) => m.stageId === s.id);
  const started = ms.some((m) => m.status !== "scheduled" || m.sets.length > 0);
  const review = ms.filter((m) => m.needsReview);
  const pinned = ms.filter((m) => m.overrides.teams && !m.needsReview);
  return (
    <div className="flex flex-col gap-4">
      {review.map((m) => (
        <Alert key={m.id} variant="warning">
          <TriangleAlert />
          <AlertDescription className="flex flex-col gap-2 text-foreground">
            <span>
              <strong>{m.label ?? `M${m.number}`}:</strong> {m.reviewReason ?? "An earlier result changed after this match was played."}
            </span>
            <div className="flex flex-wrap gap-2">
              <form action={reviewForm}>
                {hidden}
                <input type="hidden" name="matchId" value={m.id} />
                <input type="hidden" name="action" value="accept" />
                <SubmitButton size="sm">Use the correct teams (clears its score)</SubmitButton>
              </form>
              <form action={reviewForm}>
                {hidden}
                <input type="hidden" name="matchId" value={m.id} />
                <input type="hidden" name="action" value="keep" />
                <SubmitButton size="sm" variant="outline">
                  Keep as played
                </SubmitButton>
              </form>
            </div>
          </AlertDescription>
        </Alert>
      ))}

      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h3 className="text-sm font-bold">Lines</h3>
          {started && <span className="text-xs text-muted-foreground">Play has started, so lines no longer follow results on their own.</span>}
        </div>
        <ol className="flex flex-col divide-y rounded-lg border text-sm">
          {seeds.map((row) => (
            <li key={row.seed} className="flex flex-col gap-1.5 px-3 py-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span>
                  <span className="mr-2 inline-block w-14 text-muted-foreground">Line {row.seed}</span>
                  <span className="font-semibold">{row.teamId ? nameOf(row.teamId) : "Not decided"}</span>
                  {row.source === "manual" && (
                    <Badge variant="warning" className="ml-2">
                      Set by hand
                    </Badge>
                  )}
                </span>
                <span className="text-xs text-muted-foreground">{row.label}</span>
              </div>
              {row.note && row.note !== row.label && <p className="text-xs text-muted-foreground">{row.note}</p>}
              <form action={setLineTeamForm} className="flex flex-wrap items-center gap-2">
                {hidden}
                <input type="hidden" name="stageId" value={s.id} />
                <input type="hidden" name="seed" value={row.seed} />
                <NativeSelect aria-label={`Team for line ${row.seed}`} name="teamId" defaultValue={row.teamId ?? ""} wrapperClassName="min-w-0 flex-1 basis-40" className="h-8 text-sm">
                  <NativeSelectOption value="">Not decided</NativeSelectOption>
                  {v.teams.map((t) => (
                    <NativeSelectOption key={t.id} value={t.id}>
                      {t.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                <SubmitButton size="sm" variant="outline">
                  Set by hand
                </SubmitButton>
              </form>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap gap-2">
          <form action={autoLinesForm}>
            {hidden}
            <input type="hidden" name="stageId" value={s.id} />
            <SubmitButton size="sm" variant="outline">
              Refresh from results
            </SubmitButton>
          </form>
          {seeds.some((r) => r.source === "manual") && (
            <form action={autoLinesForm}>
              {hidden}
              <input type="hidden" name="stageId" value={s.id} />
              <input type="hidden" name="reset" value="1" />
              <SubmitButton size="sm" variant="outline" confirm="Every hand-set line goes back to following its source." confirmLabel="Reset lines">
                Undo hand-set lines
              </SubmitButton>
            </form>
          )}
        </div>
        {cfg.rematchGuard && (
          <p className="text-xs text-muted-foreground">
            Rematch guard: lines {cfg.rematchGuard.lines.join(", ")} may move so first-round opponents {cfg.rematchGuard.scope === "pool" ? "weren’t in the same pool" : "haven’t already played"}.
          </p>
        )}
      </section>

      {pinned.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-bold">Matches with hand-set teams</h3>
          {pinned.map((m) => (
            <form key={m.id} action={unpinForm} className="flex flex-wrap items-center gap-2 text-sm">
              {hidden}
              <input type="hidden" name="matchId" value={m.id} />
              <span className="flex-1">
                {m.label ?? `M${m.number}`}: {nameOf(m.teamAId)} vs {nameOf(m.teamBId)}
              </span>
              <SubmitButton size="sm" variant="outline">
                Make automatic
              </SubmitButton>
            </form>
          ))}
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-bold">Matches</h3>
        <MatchList v={v} ms={ms} nameOf={nameOf} openSides={openSides} />
      </section>
    </div>
  );
}

export function PoolsLive({ s, v, nameOf, openSides }: LiveProps & { children?: React.ReactNode }) {
  const ms = v.matches.filter((m) => m.stageId === s.id);
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-bold">Matches</h3>
      {v.pools
        .filter((p) => p.stageId === s.id)
        .map((p) => (
          <Collapsible key={p.id} className="rounded-lg border">
            <CollapsibleTrigger className="group flex w-full items-center justify-between p-3 text-left text-sm font-semibold">
              {p.name}
              <span className="flex items-center gap-2 font-normal text-muted-foreground">
                {ms.filter((m) => m.poolId === p.id && m.status === "final").length}/{ms.filter((m) => m.poolId === p.id).length} final
                <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" />
              </span>
            </CollapsibleTrigger>
            <CollapsibleContent className="border-t p-2">
              <MatchList v={v} ms={ms.filter((m) => m.poolId === p.id)} nameOf={nameOf} openSides={openSides} />
            </CollapsibleContent>
          </Collapsible>
        ))}
    </div>
  );
}
