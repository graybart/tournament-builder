import { notFound } from "next/navigation";
import { getTournamentSetup } from "@/db/queries";
import { getDivisionContext } from "@/lib/division";
import { Flash, type FlashParams } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { roundRobinMatchCount } from "@/engine/pools";
import { addPool, deletePool, moveTeam, redistributeTeams, renamePool } from "../../actions";
import { PoolStandings } from "./PoolStandings";
import { ChevronDown, Lock, Plus, Shuffle, TriangleAlert } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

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

  const div = setup.division ? <input type="hidden" name="div" value={setup.division.id} /> : null;
  const MoveForm = ({ teamId, currentPoolId }: { teamId: number; currentPoolId: number | null }) => (
    <form action={moveTeam} className="flex gap-2">
      <input type="hidden" name="tid" value={t.id} />
      {div}
      <input type="hidden" name="teamId" value={teamId} />
      <NativeSelect aria-label="Move to" id={`move-${teamId}`} name="toPoolId" defaultValue={currentPoolId ?? 0} wrapperClassName="min-w-0 flex-1" className="h-9 text-sm" disabled={locked}>
        {pools.map((p) => (
          <NativeSelectOption key={p.id} value={p.id}>
            {p.name}
          </NativeSelectOption>
        ))}
        <NativeSelectOption value={0}>Unassigned</NativeSelectOption>
      </NativeSelect>
      <SubmitButton variant="outline" size="sm" pendingText="Moving…" disabled={locked}>
        Move
      </SubmitButton>
    </form>
  );

  return (
    <div className="flex flex-col gap-5">
      <Flash ok={sp.ok} error={sp.error} />
      {locked && (
        <Alert variant="warning">
          <Lock />
          <AlertDescription className="text-foreground">A pool schedule exists ({poolMatchCount} matches), so pool membership is locked.</AlertDescription>
        </Alert>
      )}
      {uneven && !locked && (
        <Alert variant="warning">
          <TriangleAlert />
          <AlertDescription className="text-foreground">Pool sizes differ by more than one team ({sizes.join(", ")}). That’s allowed, but double-check it’s intended.</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-wrap gap-2">
        <form action={redistributeTeams}>
          <input type="hidden" name="tid" value={t.id} />
          {div}
          <SubmitButton
            variant="outline"
            pendingText="Re-distributing…"
            disabled={locked}
            confirm="Re-distribute ALL teams across the pools by seed? Current pool assignments will be replaced."
            confirmLabel="Re-distribute"
          >
            <Shuffle /> Re-distribute by seed (snake)
          </SubmitButton>
        </form>
        <form action={addPool}>
          <input type="hidden" name="tid" value={t.id} />
          {div}
          <SubmitButton variant="outline" pendingText="Adding…">
            <Plus /> Add pool
          </SubmitButton>
        </form>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {pools.map((p) => (
          <Card key={p.id} aria-labelledby={`pool-${p.id}`} role="region">
            <CardHeader>
              <CardTitle id={`pool-${p.id}`} className="text-lg">
                {p.name}
              </CardTitle>
              <CardDescription>
                {p.teams.length} teams · {roundRobinMatchCount(p.teams.length)} matches
              </CardDescription>
            </CardHeader>
            <CardContent className="flex-1">
              {p.teams.length === 0 ? (
                <p className="text-sm text-muted-foreground">Empty</p>
              ) : (
                <ol className="flex flex-col gap-3">
                  {p.teams.map((team) => (
                    <li key={team.id} className="flex flex-col gap-1.5">
                      <span className="flex items-center gap-2 font-semibold">
                        {team.name}
                        {team.seed ? <Badge variant="secondary">seed {team.seed}</Badge> : null}
                      </span>
                      <MoveForm teamId={team.id} currentPoolId={p.id} />
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
            <CardFooter className="border-t">
              <Collapsible className="w-full">
                <CollapsibleTrigger className="group flex min-h-9 items-center gap-1 text-sm font-semibold text-link">
                  Rename or delete <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" />
                </CollapsibleTrigger>
                <CollapsibleContent className="flex flex-col gap-2 pt-2">
                  <form action={renamePool} className="flex gap-2">
                    <input type="hidden" name="tid" value={t.id} />
                    {div}
                    <input type="hidden" name="poolId" value={p.id} />
                    <Input aria-label="Pool name" id={`rename-${p.id}`} name="name" defaultValue={p.name} className="h-9 min-w-0 flex-1" />
                    <SubmitButton variant="outline" size="sm" pendingText="Saving…">
                      Rename
                    </SubmitButton>
                  </form>
                  <form action={deletePool} className="flex items-center gap-2">
                    <input type="hidden" name="tid" value={t.id} />
                    {div}
                    <input type="hidden" name="poolId" value={p.id} />
                    <SubmitButton variant="outline-destructive" size="sm" pendingText="Deleting…" disabled={p.teams.length > 0} confirm={`Delete ${p.name}?`} confirmLabel="Delete pool">
                      Delete pool
                    </SubmitButton>
                    {p.teams.length > 0 && <span className="text-sm text-muted-foreground">Empty it first.</span>}
                  </form>
                </CollapsibleContent>
              </Collapsible>
            </CardFooter>
          </Card>
        ))}
      </div>

      {unassigned.length > 0 && (
        <Card className="border-warning" aria-labelledby="unassigned" role="region">
          <CardHeader>
            <CardTitle id="unassigned" className="text-lg">
              Unassigned
            </CardTitle>
            <CardAction>
              <Badge variant="warning">{unassigned.length}</Badge>
            </CardAction>
          </CardHeader>
          <CardContent>
            <ol className="flex flex-col gap-3">
              {unassigned.map((team) => (
                <li key={team.id} className="flex flex-col gap-1.5">
                  <span className="font-semibold">{team.name}</span>
                  <MoveForm teamId={team.id} currentPoolId={null} />
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      )}
      <PoolStandings tid={t.id} />
    </div>
  );
}
