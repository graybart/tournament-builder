import { notFound } from "next/navigation";
import Link from "next/link";
import { getPoolStageData } from "@/db/queries";
import { getDivisionContext } from "@/lib/division";
import { poolStandings } from "@/lib/poolStandings";
import { StandingsTable } from "@/components/StandingsTable";
import { TIEBREAKER_LABELS, defaultTiebreakers, type PoolStageConfig } from "@/engine/types";
import { OverrideEditor } from "./OverrideEditor";

export const dynamic = "force-dynamic";

export default async function StandingsPage({ params }: { params: Promise<{ tid: string }> }) {
  const tid = Number((await params).tid);
  const dctx = await getDivisionContext(tid);
  const data = await getPoolStageData(tid, dctx.current?.id);
  if (!data) notFound();
  const { tournament: t, stage } = data;
  if (!stage) return <p className="card">No pool stage.</p>;
  const name = new Map(data.teams.map((x) => [x.id, x.name]));
  const nameOf = (id: number) => name.get(id) ?? "?";
  const all = poolStandings(stage, data.pools, data.members, data.matches, nameOf);
  const config = stage.config as PoolStageConfig;
  const tbs = config.tiebreakers?.length ? config.tiebreakers : defaultTiebreakers(stage.matchFormat);
  const showSplits = stage.matchFormat.mode === "fixed_sets";

  return (
    <div className="flex flex-col gap-4">
      <p className="hint">
        Tiebreakers in order: {tbs.map((k) => TIEBREAKER_LABELS[k]).join(" → ")}.{" "}
        <Link href={`/admin/t/${t.id}`} className="font-medium text-darkgold underline">
          Change
        </Link>
        {showSplits && " Splits count as half a win."} * = still tied after every tiebreaker.
      </p>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {all.map(({ pool, rows, completed, total, overridden }) => (
          <section key={pool.id} className="card flex flex-col gap-3" aria-labelledby={`p-${pool.id}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id={`p-${pool.id}`} className="text-lg font-semibold">
                {pool.name}
              </h2>
              <span className="hint">
                {completed}/{total} matches final
                {overridden && <span className="ml-2 rounded bg-bright-blue px-2 py-0.5 text-xs font-bold text-white">Manual order</span>}
              </span>
            </div>
            {rows.some((r) => r.unresolved) && (
              <p className="rounded-md border-2 border-buzz bg-buzz/10 px-3 py-2 text-sm font-medium">
                Unbreakable tie — set the order by hand before seeding brackets.
              </p>
            )}
            <StandingsTable rows={rows} nameOf={nameOf} caption={`${pool.name} standings`} showSplits={showSplits} />
            <OverrideEditor
              tid={t.id}
              poolId={pool.id}
              poolName={pool.name}
              teams={rows.map((r) => ({ id: r.teamId, name: nameOf(r.teamId) }))}
              overridden={overridden}
            />
          </section>
        ))}
      </div>
    </div>
  );
}
