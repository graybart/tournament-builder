import { notFound } from "next/navigation";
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
    <div className="flex flex-col gap-6">
      <Flash ok={sp.ok} error={sp.error} />

      {wantsSwiss && !swiss && (
        <form action={createSwissForm} className="card flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Set up Swiss rounds</h2>
          <p className="hint">
            Every team plays the same number of Swiss rounds after pools, paired with teams on the same record. The starting order
            comes from pool results.
          </p>
          <input type="hidden" name="tid" value={t.id} />
          {dctx.current && <input type="hidden" name="div" value={dctx.current.id} />}
          <div className="grid grid-cols-2 gap-3">
            <div className="field">
              <label htmlFor="s-rounds">Rounds</label>
              <input id="s-rounds" name="rounds" type="number" min={1} max={10} defaultValue={3} />
            </div>
            <div className="field">
              <label htmlFor="s-format">Match format</label>
              <select id="s-format" name="format" defaultValue="two25">
                <option value="two25">2 sets to 25</option>
                <option value="bo3">Best of 3 (25, 25, 15)</option>
                <option value="one25">1 set to 25</option>
              </select>
            </div>
          </div>
          <SubmitButton>Create Swiss stage</SubmitButton>
        </form>
      )}

      {swiss && <SwissSection data={swiss} tid={t.id} nameOf={nameOf} courtName={courtName} tz={tz} />}

      {brackets.map((b) => {
        const cfg = b.stage.config as BracketStageConfig;
        const started = b.matches.some((m) => m.status !== "scheduled" || m.sets.length > 0);
        const rounds = buildBracketRounds(b.matches, b.stage.matchFormat, b.seeds, nameOf, courtName, tz);
        const flagged = b.matches.filter((m) => m.needsReview);
        const pinned = b.matches.filter((m) => m.overrides.teams);
        const drift = started
          ? b.seeds.filter((s) => s.source === "auto" && b.computed?.seeds[s.seed - 1] && b.computed.seeds[s.seed - 1]!.teamId !== s.teamId)
          : [];
        const seededTeams = b.seeds.map((s) => s.teamId).filter(Boolean);
        const dupes = seededTeams.filter((id, i) => seededTeams.indexOf(id) !== i);
        const sourceName = data.stages.find((s) => s.id === cfg.sourceStageId)?.name ?? "?";
        return (
          <section key={b.stage.id} id={`b-${b.stage.id}`} className="card flex flex-col gap-4" aria-labelledby={`bh-${b.stage.id}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id={`bh-${b.stage.id}`} className="text-xl font-bold">
                {b.stage.name}
              </h2>
              <span className="hint">
                {b.seeds.length} teams · {ordinal(cfg.entry.from)}
                {cfg.entry.to !== cfg.entry.from ? `–${ordinal(cfg.entry.to)}` : ""} from {sourceName}
                {cfg.entry.bestOfNext && t.settings.advanceBestThirds ? ` + best ${cfg.entry.bestOfNext}` : ""} ·{" "}
                {cfg.seeding === "fixed" ? "fixed slots" : "ranked across pools"}
              </span>
            </div>

            {!started && (
              <p className="rounded-md bg-diploma px-3 py-2 text-sm">
                {b.computed?.complete
                  ? "Seeds are set from final standings. They’ll keep following standings (e.g. corrections) until the first bracket match starts."
                  : "Projected: seeds follow the live standings until the first bracket match starts. Hand-set seeds stay put."}
              </p>
            )}

            {flagged.length > 0 && (
              <div className="flex flex-col gap-2 rounded-md border-2 border-buzz bg-buzz/10 p-3" role="alert">
                <h3 className="font-semibold">⚠ {flagged.length} match(es) need review</h3>
                {flagged.map((m) => (
                  <div key={m.id} className="flex flex-col gap-2">
                    <p className="text-sm">
                      <strong>M{m.number}</strong> was played as {m.teamAId ? nameOf(m.teamAId) : "TBD"} vs {m.teamBId ? nameOf(m.teamBId) : "TBD"} (
                      {formatSets(m.sets) || m.status}). {m.reviewReason}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <form action={reviewForm}>
                        <input type="hidden" name="tid" value={t.id} />
                        <input type="hidden" name="matchId" value={m.id} />
                        <input type="hidden" name="action" value="accept" />
                        <input type="hidden" name="anchor" value={`b-${b.stage.id}`} />
                        <SubmitButton className="btn-danger btn-sm" confirm={`Clear M${m.number}'s scores so the correct teams can play it?`}>
                          Clear scores, use correct teams
                        </SubmitButton>
                      </form>
                      <form action={reviewForm}>
                        <input type="hidden" name="tid" value={t.id} />
                        <input type="hidden" name="matchId" value={m.id} />
                        <input type="hidden" name="action" value="keep" />
                        <input type="hidden" name="anchor" value={`b-${b.stage.id}`} />
                        <SubmitButton className="btn-secondary btn-sm">Keep as played</SubmitButton>
                      </form>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {drift.length > 0 && (
              <form action={reseedForm} className="flex flex-col gap-2 rounded-md border-2 border-buzz bg-buzz/10 p-3">
                <h3 className="font-semibold">Standings changed after this bracket started</h3>
                <ul className="text-sm">
                  {drift.map((s) => (
                    <li key={s.seed}>
                      Seed {s.seed}: now {b.computed!.seeds[s.seed - 1]!.teamId ? nameOf(b.computed!.seeds[s.seed - 1]!.teamId!) : "empty"}{" "}
                      (currently {s.teamId ? nameOf(s.teamId) : "empty"})
                    </li>
                  ))}
                </ul>
                <input type="hidden" name="tid" value={t.id} />
                <input type="hidden" name="stageId" value={b.stage.id} />
                <input type="hidden" name="anchor" value={`b-${b.stage.id}`} />
                <SubmitButton className="btn-primary btn-sm" confirm="Apply the new seeds? Unplayed matches update; played ones get flagged for review.">
                  Apply new seeds
                </SubmitButton>
              </form>
            )}

            <BracketView rounds={rounds} hrefBase={`/admin/t/${t.id}/scores`} label={b.stage.name} />

            <details>
              <summary className="flex min-h-12 cursor-pointer items-center font-semibold text-darkgold">
                Seeds ({b.seeds.length}) — view or set by hand
              </summary>
              {cfg.seeding === "fixed" && (
                <p className="hint mt-2">
                  Each line is tied to a finishing place, so teams can see where they’ll go before pools finish. Change a line’s place
                  (picking one another line has swaps them), or set a team by hand to override.
                </p>
              )}
              {dupes.length > 0 && (
                <p className="mt-2 text-sm font-medium text-azalea">A team holds more than one seed: {[...new Set(dupes)].map((id) => nameOf(id!)).join(", ")}.</p>
              )}
              <ol className="mt-2 flex flex-col gap-2">
                {b.seeds.map((s) => (
                  <li key={s.seed} className="flex flex-col gap-1 rounded-md border border-navy/15 p-2">
                    <form action={setSeedForm} className="flex flex-wrap items-center gap-2">
                      <input type="hidden" name="tid" value={t.id} />
                      <input type="hidden" name="stageId" value={b.stage.id} />
                      <input type="hidden" name="seed" value={s.seed} />
                      <input type="hidden" name="anchor" value={`b-${b.stage.id}`} />
                      <span className="w-8 font-bold tabular-nums">#{s.seed}</span>
                      <span className="w-28 text-sm text-navy/70">{s.label}</span>
                      <label className="sr-only" htmlFor={`seed-${b.stage.id}-${s.seed}`}>
                        Team for seed {s.seed}
                      </label>
                      <select id={`seed-${b.stage.id}-${s.seed}`} name="teamId" defaultValue={s.teamId ?? ""} className="min-w-0 flex-1 basis-40 text-sm">
                        <option value="">— empty —</option>
                        {data.teams.map((tm) => (
                          <option key={tm.id} value={tm.id}>
                            {tm.name}
                          </option>
                        ))}
                      </select>
                      <SubmitButton className="btn-secondary btn-sm" pendingText="…">
                        Set
                      </SubmitButton>
                      {s.source === "manual" && <span className="rounded bg-bright-blue px-2 text-xs font-bold text-white">Hand-set</span>}
                    </form>
                    {cfg.seeding === "fixed" && (
                      <form action={setSlotForm} className="flex flex-wrap items-center gap-2 pl-10">
                        <input type="hidden" name="tid" value={t.id} />
                        <input type="hidden" name="stageId" value={b.stage.id} />
                        <input type="hidden" name="seed" value={s.seed} />
                        <input type="hidden" name="anchor" value={`b-${b.stage.id}`} />
                        <label className="text-xs font-medium" htmlFor={`slot-${b.stage.id}-${s.seed}`}>
                          Tied to
                        </label>
                        <select
                          id={`slot-${b.stage.id}-${s.seed}`}
                          name="slot"
                          defaultValue={s.slot ? encodeSlot(s.slot) : ""}
                          className="!min-h-10 min-w-0 flex-1 basis-32 text-sm"
                        >
                          {slotOptions(cfg).map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                        <SubmitButton className="btn-secondary btn-sm" pendingText="…">
                          Change
                        </SubmitButton>
                      </form>
                    )}
                    {s.note && <p className="text-xs text-navy/70">{s.note}</p>}
                  </li>
                ))}
              </ol>
              <div className="mt-3 flex flex-wrap gap-2">
                <form action={reseedForm}>
                  <input type="hidden" name="tid" value={t.id} />
                  <input type="hidden" name="stageId" value={b.stage.id} />
                  <input type="hidden" name="anchor" value={`b-${b.stage.id}`} />
                  <SubmitButton className="btn-secondary btn-sm">Re-seed from standings (keep hand-set)</SubmitButton>
                </form>
                <form action={reseedForm}>
                  <input type="hidden" name="tid" value={t.id} />
                  <input type="hidden" name="stageId" value={b.stage.id} />
                  <input type="hidden" name="reset" value="1" />
                  <input type="hidden" name="anchor" value={`b-${b.stage.id}`} />
                  <SubmitButton className="btn-danger btn-sm" confirm="Discard every hand-set seed and use standings?">
                    Reset all seeds
                  </SubmitButton>
                </form>
              </div>
            </details>

            {pinned.length > 0 && (
              <div className="flex flex-col gap-1 text-sm">
                <span className="font-semibold">Hand-pinned teams</span>
                {pinned.map((m) => (
                  <form key={m.id} action={unpinForm} className="flex items-center gap-2">
                    <input type="hidden" name="tid" value={t.id} />
                    <input type="hidden" name="matchId" value={m.id} />
                    <input type="hidden" name="anchor" value={`b-${b.stage.id}`} />
                    <span>M{m.number} won’t follow the bracket automatically.</span>
                    <SubmitButton className="btn-secondary btn-sm">Make automatic</SubmitButton>
                  </form>
                ))}
              </div>
            )}

            <form action={deleteStageForm}>
              <input type="hidden" name="tid" value={t.id} />
              <input type="hidden" name="stageId" value={b.stage.id} />
              <SubmitButton className="btn-danger btn-sm" confirm={`Delete ${b.stage.name} and its matches?`} disabled={started}>
                Delete bracket
              </SubmitButton>
              {started && <span className="hint ml-2">Clear its scores to delete.</span>}
            </form>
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
  return (
    <section className="card flex flex-col gap-4" aria-labelledby="swiss-h" id="swiss">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="swiss-h" className="text-xl font-bold">
          {data.stage.name}
        </h2>
        <span className="hint">
          Round {roundsPlayed} of {cfg.rounds} scheduled
        </span>
      </div>
      {data.swissRows && data.swissRows.length > 0 && (
        <StandingsTable
          rows={data.swissRows}
          nameOf={nameOf}
          caption="Swiss standings"
          showSplits={data.stage.matchFormat.mode === "fixed_sets"}
        />
      )}
      {Array.from({ length: roundsPlayed }, (_, i) => i + 1).map((r) => (
        <div key={r} className="flex flex-col gap-1">
          <h3 className="font-semibold">Round {r}</h3>
          <ul className="flex flex-col gap-1 text-sm">
            {data.matches
              .filter((m) => m.round === r)
              .map((m) => (
                <li key={m.id} className="flex flex-wrap justify-between gap-2 border-b border-navy/10 py-1">
                  <a href={`/admin/t/${tid}/scores/${m.id}`} className="font-medium underline-offset-2 hover:underline">
                    M{m.number}: {m.teamAId ? nameOf(m.teamAId) : "TBD"} vs {m.teamBId ? nameOf(m.teamBId) : "TBD"}
                  </a>
                  <span className="text-navy/70">
                    {m.status === "final" ? formatSets(m.sets) : `${courtName(m.courtId)} · ${formatTime(m.estStart, tz)}`}
                  </span>
                </li>
              ))}
            {cfg.byes?.[r - 1] ? <li className="py-1 italic text-navy/70">Bye: {nameOf(cfg.byes[r - 1]!)}</li> : null}
          </ul>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        {roundsPlayed < cfg.rounds && (
          <form action={swissRoundForm} className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="tid" value={tid} />
            <input type="hidden" name="stageId" value={data.stage.id} />
            <input type="hidden" name="anchor" value="swiss" />
            <SubmitButton pendingText="Pairing…">Generate round {roundsPlayed + 1}</SubmitButton>
            <label className="flex min-h-12 items-center gap-2 text-sm">
              <input type="checkbox" name="force" className="size-5" /> even if earlier matches aren’t final
            </label>
          </form>
        )}
        {roundsPlayed > 0 && (
          <form action={deleteSwissRoundForm}>
            <input type="hidden" name="tid" value={tid} />
            <input type="hidden" name="stageId" value={data.stage.id} />
            <input type="hidden" name="anchor" value="swiss" />
            <SubmitButton className="btn-danger btn-sm" confirm={`Delete round ${roundsPlayed}? Only possible before it has scores.`}>
              Delete round {roundsPlayed}
            </SubmitButton>
          </form>
        )}
        {roundsPlayed === 0 && (
          <form action={reseedSwissForm}>
            <input type="hidden" name="tid" value={tid} />
            <input type="hidden" name="stageId" value={data.stage.id} />
            <input type="hidden" name="anchor" value="swiss" />
            <SubmitButton className="btn-secondary btn-sm">Refresh starting order from pools</SubmitButton>
          </form>
        )}
        <form action={deleteStageForm}>
          <input type="hidden" name="tid" value={tid} />
          <input type="hidden" name="stageId" value={data.stage.id} />
          <SubmitButton className="btn-danger btn-sm" confirm="Delete the Swiss stage?">
            Delete Swiss stage
          </SubmitButton>
        </form>
      </div>
    </section>
  );
}
