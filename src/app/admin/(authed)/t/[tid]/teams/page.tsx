import { notFound } from "next/navigation";
import { getTournamentSetup } from "@/db/queries";
import { Flash, type FlashParams } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { addTeam, deleteTeam, updateTeam } from "../actions";
import { ImportTeams } from "./ImportTeams";

export default async function TeamsPage({
  params,
  searchParams,
}: {
  params: Promise<{ tid: string }>;
  searchParams: FlashParams;
}) {
  const [{ tid }, sp] = await Promise.all([params, searchParams]);
  const setup = await getTournamentSetup(Number(tid));
  if (!setup) notFound();
  const { tournament: t, teams, pools, poolMatchCount } = setup;
  const locked = poolMatchCount > 0;
  const poolName = new Map(pools.map((p) => [p.id, p.name]));

  return (
    <div className="flex flex-col gap-6">
      <Flash ok={sp.ok} error={sp.error} />

      <section className="card">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">Teams ({teams.length})</h2>
          <span className="hint">Seed 1 = strongest. Seeds drive the snake into pools.</span>
        </div>
        {teams.length === 0 ? (
          <p>No teams yet. Add one below or import a list.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-navy/10">
            {teams.map((team) => (
              <li key={team.id} className="py-3">
                <form action={updateTeam} className="grid grid-cols-[1fr_5rem] gap-2 sm:grid-cols-[2fr_1.5fr_5rem_auto_auto] sm:items-end">
                  <input type="hidden" name="tid" value={t.id} />
                  <input type="hidden" name="id" value={team.id} />
                  <div className="field">
                    <label htmlFor={`name-${team.id}`} className="text-sm">
                      Name
                    </label>
                    <input id={`name-${team.id}`} name="name" defaultValue={team.name} required />
                  </div>
                  <div className="field">
                    <label htmlFor={`seed-${team.id}`} className="text-sm">
                      Seed
                    </label>
                    <input id={`seed-${team.id}`} name="seed" type="number" min={1} inputMode="numeric" defaultValue={team.seed ?? ""} />
                  </div>
                  <div className="field col-span-2 sm:col-span-1 sm:row-start-1 sm:col-start-2">
                    <label htmlFor={`club-${team.id}`} className="text-sm">
                      Club
                    </label>
                    <input id={`club-${team.id}`} name="club" defaultValue={team.club} />
                  </div>
                  <div className="col-span-2 flex items-center gap-2 sm:col-span-1">
                    <span className="hint whitespace-nowrap">{team.poolId ? poolName.get(team.poolId) : "No pool"}</span>
                  </div>
                  <div className="col-span-2 flex gap-2 sm:col-span-1">
                    <SubmitButton className="btn-secondary btn-sm flex-1" pendingText="…">
                      Save
                    </SubmitButton>
                    <SubmitButton
                      formAction={deleteTeam}
                      className="btn-danger btn-sm"
                      pendingText="…"
                      confirm={`Delete ${team.name}?`}
                      disabled={locked}
                      aria-label={`Delete ${team.name}`}
                    >
                      Delete
                    </SubmitButton>
                  </div>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <form action={addTeam} className="card flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Add a team</h2>
        <input type="hidden" name="tid" value={t.id} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div className="field sm:col-span-2">
            <label htmlFor="new-name">Name</label>
            <input id="new-name" name="name" required />
          </div>
          <div className="field">
            <label htmlFor="new-club">Club</label>
            <input id="new-club" name="club" />
          </div>
          <div className="field">
            <label htmlFor="new-seed">Seed</label>
            <input id="new-seed" name="seed" type="number" min={1} inputMode="numeric" />
          </div>
          <div className="field sm:col-span-2">
            <label htmlFor="new-pool">Pool</label>
            <select id="new-pool" name="poolId" defaultValue="0" disabled={locked}>
              <option value="0">Unassigned</option>
              {pools.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <SubmitButton>Add team</SubmitButton>
      </form>

      <ImportTeams tid={t.id} locked={locked} />
    </div>
  );
}
