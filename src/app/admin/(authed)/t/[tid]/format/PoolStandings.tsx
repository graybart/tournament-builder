import Link from "next/link";
import { getPoolStageData } from "@/db/queries";
import { getDivisionContext } from "@/lib/division";
import { poolStandings } from "@/lib/poolStandings";
import { StandingsTable } from "@/components/StandingsTable";
import { TIEBREAKER_LABELS, defaultTiebreakers, type PoolStageConfig } from "@/engine/types";
import { OverrideEditor } from "./OverrideEditor";
import { TriangleAlert } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Pool standings with the manual-order editor for ties nothing else breaks. */
export async function PoolStandings({ tid }: { tid: number }) {
  const dctx = await getDivisionContext(tid);
  const data = await getPoolStageData(tid, dctx.current?.id);
  if (!data) return null;
  const { tournament: t, stage } = data;
  if (!stage || data.pools.length === 0) return null;
  const name = new Map(data.teams.map((x) => [x.id, x.name]));
  const nameOf = (id: number) => name.get(id) ?? "?";
  const all = poolStandings(stage, data.pools, data.members, data.matches, nameOf);
  const config = stage.config as PoolStageConfig;
  const tbs = config.tiebreakers?.length ? config.tiebreakers : defaultTiebreakers(stage.matchFormat);
  const showSplits = stage.matchFormat.mode === "fixed_sets";

  return (
    <section className="flex flex-col gap-4" aria-labelledby="pool-standings">
      <h2 id="pool-standings" className="text-lg font-bold">
        Standings and ties
      </h2>
      <p className="text-sm text-muted-foreground">
        Tiebreakers in order: {tbs.map((k) => TIEBREAKER_LABELS[k]).join(" → ")}.{" "}
        <Link href={`/admin/t/${t.id}`} className="font-semibold text-link underline-offset-2 hover:underline">
          Change
        </Link>
        {showSplits && " Splits count as half a win."} * = still tied after every tiebreaker.
      </p>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {all.map(({ pool, rows, completed, total, overridden }) => (
          <Card key={pool.id} aria-labelledby={`p-${pool.id}`} role="region">
            <CardHeader>
              <CardTitle id={`p-${pool.id}`} className="text-lg">
                {pool.name}
              </CardTitle>
              <CardDescription>
                {completed}/{total} matches final
              </CardDescription>
              {overridden && (
                <CardAction>
                  <Badge className="bg-link text-white">Manual order</Badge>
                </CardAction>
              )}
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {/* Ties only matter once the pool is done; mid-pool every 0–0 team looks "tied". */}
              {total > 0 && completed === total && rows.some((r) => r.unresolved) && (
                <Alert variant="warning">
                  <TriangleAlert />
                  <AlertDescription className="text-foreground">Unbreakable tie — set the order by hand before seeding brackets.</AlertDescription>
                </Alert>
              )}
              <StandingsTable rows={rows} nameOf={nameOf} caption={`${pool.name} standings`} showSplits={showSplits} />
              {(overridden || (total > 0 && completed === total)) && <OverrideEditor tid={t.id} poolId={pool.id} poolName={pool.name} teams={rows.map((r) => ({ id: r.teamId, name: nameOf(r.teamId) }))} overridden={overridden} />}
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  );
}
