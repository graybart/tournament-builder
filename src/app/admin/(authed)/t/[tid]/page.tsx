import { notFound } from "next/navigation";
import { getTournamentSetup } from "@/db/queries";
import { Flash, type FlashParams } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { TiebreakerEditor } from "@/components/TiebreakerEditor";
import { deleteTournament } from "../../../actions";
import { addDivision, removeDivision, updateCourts, updateDivision, updatePoolStage, updateTournament } from "./actions";
import { CourtsEditor } from "@/components/CourtsEditor";
import { divisionCode, getDivisionContext } from "@/lib/division";
import type { PoolStageConfig } from "@/engine/types";

export default async function SettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ tid: string }>;
  searchParams: FlashParams;
}) {
  const [{ tid }, sp] = await Promise.all([params, searchParams]);
  const dctx = await getDivisionContext(Number(tid));
  const setup = await getTournamentSetup(Number(tid), dctx.current?.id);
  if (!setup) notFound();
  const { tournament: t, poolStage, courts, division } = setup;
  const multi = dctx.multi;
  const teamCount = (divId: number) => setup.teams.filter((x) => x.divisionId === divId).length;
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
        <label className="flex min-h-12 items-center gap-3">
          <input type="checkbox" name="multiDivision" defaultChecked={!!s.multiDivision} className="size-5" />
          <span>
            Several divisions in this tournament
            <span className="hint block">Adds a division picker here and on the public site. Leave off for a single division.</span>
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
        <div className="field">
          <label htmlFor="about">About this event (public “About Event” page)</label>
          <textarea id="about" name="about" rows={6} defaultValue={t.about} placeholder={"Location, contacts, rules, parking…\nLinks like https://example.com become clickable."} />
        </div>
        <div className="field">
          <label htmlFor="logoUrl">Logo image link (optional)</label>
          <input id="logoUrl" name="logoUrl" type="url" inputMode="url" placeholder="https://…/logo.png" defaultValue={t.logoUrl} />
        </div>
        <SubmitButton>Save event settings</SubmitButton>
      </form>

      {multi && (
        <section className="card flex flex-col gap-4" aria-labelledby="divs-h">
          <h2 id="divs-h" className="text-lg font-semibold">
            Divisions
          </h2>
          <p className="hint">
            The short code shows on chips and match labels (e.g. “18 O”). Usual courts are pre-checked when you generate that
            division’s schedule.
          </p>
          <ul className="flex flex-col gap-3">
            {dctx.divisions.map((d) => (
              <li key={d.id} className="rounded-md border border-navy/15 p-3">
                <form action={updateDivision} className="flex flex-col gap-3">
                  <input type="hidden" name="tid" value={t.id} />
                  <input type="hidden" name="id" value={d.id} />
                  <div className="grid grid-cols-[1fr_7rem] gap-2">
                    <div className="field">
                      <label className="text-sm" htmlFor={`dn-${d.id}`}>
                        Name
                      </label>
                      <input id={`dn-${d.id}`} name="name" defaultValue={d.name} required />
                    </div>
                    <div className="field">
                      <label className="text-sm" htmlFor={`dc-${d.id}`}>
                        Code
                      </label>
                      <input id={`dc-${d.id}`} name="code" defaultValue={d.code} maxLength={12} placeholder={d.name.slice(0, 6)} />
                    </div>
                  </div>
                  <fieldset>
                    <legend className="text-sm font-medium">Usual courts</legend>
                    <div className="mt-1 flex flex-wrap gap-x-4">
                      {courts.map((c) => (
                        <label key={c.id} className="flex min-h-10 items-center gap-2 text-sm">
                          <input type="checkbox" name="courtIds" value={c.id} defaultChecked={d.courtIds.includes(c.id)} className="size-5" />
                          {c.name}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div className="flex flex-wrap items-center gap-2">
                    <SubmitButton className="btn-secondary btn-sm" pendingText="…">
                      Save {divisionCode(d)}
                    </SubmitButton>
                    <span className="hint">{teamCount(d.id)} teams</span>
                  </div>
                </form>
                <form action={removeDivision} className="mt-2">
                  <input type="hidden" name="tid" value={t.id} />
                  <input type="hidden" name="id" value={d.id} />
                  <SubmitButton
                    className="btn-danger btn-sm"
                    pendingText="…"
                    disabled={teamCount(d.id) > 0 || dctx.divisions.length === 1}
                    confirm={`Delete ${d.name}?`}
                  >
                    Delete division
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
          <form action={addDivision} className="flex flex-col gap-3 rounded-md border-2 border-dashed border-navy/25 p-3">
            <h3 className="font-semibold">Add a division</h3>
            <input type="hidden" name="tid" value={t.id} />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_7rem_7rem]">
              <div className="field">
                <label className="text-sm" htmlFor="nd-name">
                  Name
                </label>
                <input id="nd-name" name="name" required placeholder="16 Club" />
              </div>
              <div className="field">
                <label className="text-sm" htmlFor="nd-code">
                  Code
                </label>
                <input id="nd-code" name="code" maxLength={12} placeholder="16 C" />
              </div>
              <div className="field">
                <label className="text-sm" htmlFor="nd-pools">
                  Pools
                </label>
                <input id="nd-pools" name="poolCount" type="number" min={0} max={64} defaultValue={2} inputMode="numeric" />
              </div>
            </div>
            <SubmitButton className="btn-secondary">Add division</SubmitButton>
          </form>
        </section>
      )}

      {poolStage && poolConfig && (
        <form action={updatePoolStage} className="card flex flex-col gap-4">
          <h2 className="text-lg font-semibold">Pool play format{multi && division ? ` — ${division.name}` : ""}</h2>
          <input type="hidden" name="tid" value={t.id} />
          {division && <input type="hidden" name="div" value={division.id} />}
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

      <CourtsEditor tid={t.id} initial={courts.map((c) => ({ id: c.id, name: c.name, streamUrl: c.streamUrl }))} action={updateCourts} />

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
