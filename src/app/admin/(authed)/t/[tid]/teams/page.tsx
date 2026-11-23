import { notFound } from "next/navigation";
import { getTournamentSetup } from "@/db/queries";
import { Flash, type FlashParams } from "@/components/Flash";
import { TeamsEditor } from "./TeamsEditor";
import { ImportTeams } from "./ImportTeams";
import { divisionCode, getDivisionContext } from "@/lib/division";
import { Badge } from "@/components/ui/badge";

export default async function TeamsPage({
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
  const { tournament: t, poolMatchCount, division } = setup;
  const multi = dctx.multi;
  const locked = poolMatchCount > 0;
  // Multi-division: this tab lists the current division's teams (switch divisions above).
  const teams = multi && division ? setup.teams.filter((x) => x.divisionId === division.id) : setup.teams;
  const lockedTeam = (divId: number) => setup.lockedDivisionIds.includes(divId);

  return (
    <div className="flex flex-col gap-5">
      <Flash ok={sp.ok} error={sp.error} />

      <TeamsEditor
        tid={t.id}
        title={
          <>
            {multi && division ? `${division.name} teams` : "Teams"} <Badge variant="secondary">{teams.length}</Badge>
          </>
        }
        initial={teams.map((x) => ({
          id: x.id,
          name: x.name,
          club: x.club,
          seed: x.seed,
          divisionId: x.divisionId,
          poolName: x.poolName ?? null,
          locked: lockedTeam(x.divisionId),
        }))}
        divisions={multi ? dctx.divisions.map((d) => ({ id: d.id, code: divisionCode(d) })) : null}
        defaultDivisionId={division?.id ?? dctx.divisions[0]?.id ?? 0}
      />

      <ImportTeams tid={t.id} locked={locked} division={division ? { id: division.id, name: division.name } : null} multi={multi} />
    </div>
  );
}
