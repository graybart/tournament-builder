import { notFound } from "next/navigation";
import { getTournamentSetup } from "@/db/queries";
import { getDivisionContext } from "@/lib/division";
import { Flash, type FlashParams } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { roundRobinMatchCount } from "@/engine/pools";
import { addPool, deletePool, moveTeam, redistributeTeams, renamePool } from "../actions";

export default async function PoolsPage({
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
  const { tournament: t, pools, unassigned, poolMatchCount } = setup;
  const locked = poolMatchCount > 0;
  const sizes = pools.map((p) => p.teams.length);
  const uneven = sizes.length > 0 && Math.max(...sizes) - Math.min(...sizes) > 1;

  const MoveForm = ({ teamId, currentPoolId }: { teamId: number; currentPoolId: number | null }) => (
    <form action={moveTeam} className="flex gap-2">
      <input type="hidden" name="tid" value={t.id} />
      {setup.division && <input type="hidden" name="div" value={setup.division.id} />}
      <input type="hidden" name="teamId" value={teamId} />
      <label className="sr-only" htmlFor={`move-${teamId}`}>
        Move to
      </label>
      <select id={`move-${teamId}`} name="toPoolId" defaultValue={currentPoolId ?? 0} className="min-w-0 flex-1 text-sm" disabled={locked}>
        {pools.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
        <option value={0}>Unassigned</option>
      </select>
      <SubmitButton className="btn-secondary btn-sm" pendingText="…" disabled={locked}>
        Move
      </SubmitButton>
    </form>
  );

  return (
    <div className="flex flex-col gap-6">
      <Flash ok={sp.ok} error={sp.error} />
      {locked && (
        <p className="rounded-md border-2 border-buzz bg-buzz/10 px-4 py-3 font-medium">
          A pool schedule exists ({poolMatchCount} matches), so pool membership is locked.
        </p>
      )}
      {uneven && !locked && (
        <p className="rounded-md border-2 border-buzz bg-buzz/10 px-4 py-3 font-medium">
          Pool sizes differ by more than one team ({sizes.join(", ")}). That's allowed, but double-check it's intended.
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        <form action={redistributeTeams}>
          <input type="hidden" name="tid" value={t.id} />
      {setup.division && <input type="hidden" name="div" value={setup.division.id} />}
          <SubmitButton
            className="btn-secondary"
            pendingText="Re-distributing…"
            disabled={locked}
            confirm="Re-distribute ALL teams across the pools by seed? Current pool assignments will be replaced."
          >
            Re-distribute by seed (snake)
          </SubmitButton>
        </form>
        <form action={addPool}>
          <input type="hidden" name="tid" value={t.id} />
      {setup.division && <input type="hidden" name="div" value={setup.division.id} />}
          <SubmitButton className="btn-secondary" pendingText="Adding…">
            + Add pool
          </SubmitButton>
        </form>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {pools.map((p) => (
          <section key={p.id} className="card flex flex-col gap-3" aria-labelledby={`pool-${p.id}`}>
            <div className="flex items-baseline justify-between gap-2">
              <h2 id={`pool-${p.id}`} className="text-lg font-semibold">
                {p.name}
              </h2>
              <span className="hint">
                {p.teams.length} teams · {roundRobinMatchCount(p.teams.length)} matches
              </span>
            </div>
            {p.teams.length === 0 ? (
              <p className="hint">Empty</p>
            ) : (
              <ol className="flex flex-col gap-3">
                {p.teams.map((team) => (
                  <li key={team.id} className="flex flex-col gap-1">
                    <span className="font-medium">
                      {team.name}
                      {team.seed ? <span className="hint"> · seed {team.seed}</span> : null}
                    </span>
                    <MoveForm teamId={team.id} currentPoolId={p.id} />
                  </li>
                ))}
              </ol>
            )}
            <details className="mt-auto">
              <summary className="flex min-h-10 cursor-pointer items-center text-sm font-medium text-darkgold">Rename or delete</summary>
              <form action={renamePool} className="mt-2 flex gap-2">
                <input type="hidden" name="tid" value={t.id} />
      {setup.division && <input type="hidden" name="div" value={setup.division.id} />}
                <input type="hidden" name="poolId" value={p.id} />
                <label className="sr-only" htmlFor={`rename-${p.id}`}>
                  Pool name
                </label>
                <input id={`rename-${p.id}`} name="name" defaultValue={p.name} className="min-w-0 flex-1" />
                <SubmitButton className="btn-secondary btn-sm" pendingText="…">
                  Rename
                </SubmitButton>
              </form>
              <form action={deletePool} className="mt-2">
                <input type="hidden" name="tid" value={t.id} />
      {setup.division && <input type="hidden" name="div" value={setup.division.id} />}
                <input type="hidden" name="poolId" value={p.id} />
                <SubmitButton className="btn-danger btn-sm" pendingText="…" disabled={p.teams.length > 0} confirm={`Delete ${p.name}?`}>
                  Delete pool
                </SubmitButton>
                {p.teams.length > 0 && <span className="hint ml-2">Empty it first.</span>}
              </form>
            </details>
          </section>
        ))}
      </div>

      {unassigned.length > 0 && (
        <section className="card flex flex-col gap-3 border-buzz" aria-labelledby="unassigned">
          <h2 id="unassigned" className="text-lg font-semibold">
            Unassigned ({unassigned.length})
          </h2>
          <ol className="flex flex-col gap-3">
            {unassigned.map((team) => (
              <li key={team.id} className="flex flex-col gap-1">
                <span className="font-medium">{team.name}</span>
                <MoveForm teamId={team.id} currentPoolId={null} />
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
