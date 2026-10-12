import { notFound } from "next/navigation";
import { getTournamentSetup } from "@/db/queries";
import { Flash, type FlashParams } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { TiebreakerEditor } from "@/components/TiebreakerEditor";
import { deleteTournament } from "../../../actions";
import { updateCourts, updatePoolStage, updateTournament } from "./actions";
import type { PoolStageConfig } from "@/engine/types";

export default async function SettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ tid: string }>;
  searchParams: FlashParams;
}) {
  const [{ tid }, sp] = await Promise.all([params, searchParams]);
  const setup = await getTournamentSetup(Number(tid));
  if (!setup) notFound();
  const { tournament: t, poolStage, courts } = setup;
  const s = t.settings;
  const poolConfig = poolStage?.config as PoolStageConfig | undefined;

  return (
    <div className="flex flex-col gap-6">
      <Flash ok={sp.ok} error={sp.error} />

      <form action={updateTournament} className="card flex flex-col gap-4">
        <h2 className="text-lg font-semibold">Event</h2>
        <input type="hidden" name="tid" value={t.id} />
        <div className="field">
          <label htmlFor="name">Name</label>
          <input id="name" name="name" defaultValue={t.name} required />
        </div>
        <div className="field">
          <label htmlFor="slug">Public link name</label>
          <input id="slug" name="slug" defaultValue={t.slug} pattern="[a-z0-9\-]+" />
          <span className="hint">Public pages live at /{t.slug}. Lowercase letters, numbers, dashes.</span>
        </div>
        <div className="field">
          <label htmlFor="venue">Venue</label>
          <input id="venue" name="venue" defaultValue={t.venue} />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="field">
            <label htmlFor="startDate">Start date</label>
            <input id="startDate" name="startDate" type="date" defaultValue={t.startDate} required />
          </div>
          <div className="field">
            <label htmlFor="endDate">End date</label>
            <input id="endDate" name="endDate" type="date" defaultValue={t.endDate} />
          </div>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-medium">Stages</legend>
          <label className="flex min-h-12 items-center gap-3">
            <input type="radio" name="format" value="pool_bracket" defaultChecked={s.format === "pool_bracket"} className="size-5" />
            Pools → bracket
          </label>
          <label className="flex min-h-12 items-center gap-3">
            <input type="radio" name="format" value="pool_swiss_bracket" defaultChecked={s.format === "pool_swiss_bracket"} className="size-5" />
            Pools → Swiss rounds → bracket
          </label>
        </fieldset>
        <label className="flex min-h-12 items-center gap-3">
          <input type="checkbox" name="advanceBestThirds" defaultChecked={s.advanceBestThirds} className="size-5" />
          <span>
            Allow “best next-place teams” to advance across pools
            <span className="hint block">Compared by set ratio, then point ratio, so uneven pools stay fair.</span>
          </span>
        </label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="field">
            <label htmlFor="defaultMatchMinutes">Estimated minutes per match</label>
            <input id="defaultMatchMinutes" name="defaultMatchMinutes" type="number" min={10} max={240} defaultValue={s.defaultMatchMinutes} />
            <span className="hint">Used for court-queue time estimates.</span>
          </div>
          <div className="field">
            <label htmlFor="staleAfterMinutes">Stale warning after (minutes)</label>
            <input id="staleAfterMinutes" name="staleAfterMinutes" type="number" min={1} max={60} defaultValue={s.staleAfterMinutes} />
            <span className="hint">Public pages warn when they haven’t refreshed for this long.</span>
          </div>
        </div>
        <SubmitButton>Save event settings</SubmitButton>
      </form>

      {poolStage && poolConfig && (
        <form action={updatePoolStage} className="card flex flex-col gap-4">
          <h2 className="text-lg font-semibold">Pool play format</h2>
          <input type="hidden" name="tid" value={t.id} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="field">
              <label htmlFor="mode">Match type</label>
              <select id="mode" name="mode" defaultValue={poolStage.matchFormat.mode}>
                <option value="fixed_sets">Fixed number of sets (splits allowed)</option>
                <option value="best_of">Best of N</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="sets">Sets</label>
              <input id="sets" name="sets" type="number" min={1} max={7} defaultValue={poolStage.matchFormat.sets} />
            </div>
            <div className="field">
              <label htmlFor="targets">Points per set</label>
              <input id="targets" name="targets" defaultValue={poolStage.matchFormat.targets.join(",")} inputMode="numeric" />
              <span className="hint">e.g. 25,25 or 25,25,15. The last number repeats.</span>
            </div>
            <div className="field">
              <label htmlFor="winBy">Win by</label>
              <input id="winBy" name="winBy" type="number" min={1} max={5} defaultValue={poolStage.matchFormat.winBy} />
            </div>
            <div className="field">
              <label htmlFor="roundRobin">Round robin</label>
              <select id="roundRobin" name="roundRobin" defaultValue={poolConfig.roundRobin}>
                <option value="full">Full</option>
                <option value="partial">Partial</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="matchesPerTeam">Matches per team (partial only)</label>
              <input id="matchesPerTeam" name="matchesPerTeam" type="number" min={1} max={20} defaultValue={poolConfig.matchesPerTeam ?? 3} />
            </div>
          </div>
          <TiebreakerEditor name="tiebreakers" initial={poolConfig.tiebreakers} />
          <SubmitButton>Save pool format</SubmitButton>
        </form>
      )}

      <form action={updateCourts} className="card flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Courts</h2>
        <input type="hidden" name="tid" value={t.id} />
        <label htmlFor="courts">One court per line, in display order</label>
        <textarea id="courts" name="courts" rows={Math.max(4, courts.length + 1)} defaultValue={courts.map((c) => c.name).join("\n")} />
        <span className="hint">Removing a line removes that court; its matches become unassigned.</span>
        <SubmitButton>Save courts</SubmitButton>
      </form>

      <form action={deleteTournament} className="card flex flex-col gap-3 border-azalea/40">
        <h2 className="text-lg font-semibold text-azalea">Delete tournament</h2>
        <input type="hidden" name="id" value={t.id} />
        <label htmlFor="confirmName">Type “{t.name}” to permanently delete everything in it</label>
        <input id="confirmName" name="confirmName" autoComplete="off" />
        <SubmitButton className="btn-danger" pendingText="Deleting…">
          Delete permanently
        </SubmitButton>
      </form>
    </div>
  );
}
