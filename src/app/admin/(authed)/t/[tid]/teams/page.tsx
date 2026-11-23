import { notFound } from "next/navigation";
import { getTournamentSetup } from "@/db/queries";
import { Flash, type FlashParams } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { addTeam, deleteTeam, updateTeam } from "../actions";
import { ImportTeams } from "./ImportTeams";
import { divisionCode, getDivisionContext } from "@/lib/division";
import { Section } from "@/components/admin/bits";
import { Badge } from "@/components/ui/badge";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Trash2 } from "lucide-react";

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
  const { tournament: t, pools, poolMatchCount, division } = setup;
  const multi = dctx.multi;
  const locked = poolMatchCount > 0;
  // Multi-division: this tab lists the current division's teams (switch divisions above).
  const teams = multi && division ? setup.teams.filter((x) => x.divisionId === division.id) : setup.teams;
  const lockedTeam = (divId: number) => setup.lockedDivisionIds.includes(divId);

  return (
    <div className="flex flex-col gap-5">
      <Flash ok={sp.ok} error={sp.error} />

      <Section
        title={
          <>
            {multi && division ? `${division.name} teams` : "Teams"} <Badge variant="secondary">{teams.length}</Badge>
          </>
        }
        description="Seed 1 = strongest. Seeds drive the snake into pools."
      >
        {teams.length === 0 ? (
          <p className="text-muted-foreground">No teams yet. Add one below or import a list.</p>
        ) : (
          <ul className="-mx-4 flex flex-col divide-y">
            {teams.map((team) => (
              <li key={team.id} className="px-4 py-3">
                <form action={updateTeam} className="grid grid-cols-[1fr_5rem] gap-2 sm:grid-cols-[2fr_1.5fr_4.5rem_auto_auto] sm:items-end">
                  <input type="hidden" name="tid" value={t.id} />
                  <input type="hidden" name="id" value={team.id} />
                  <Field className="gap-1.5">
                    <FieldLabel htmlFor={`name-${team.id}`} className="text-xs text-muted-foreground">
                      Name
                    </FieldLabel>
                    <Input id={`name-${team.id}`} name="name" defaultValue={team.name} required className="h-10" />
                  </Field>
                  <Field className="gap-1.5">
                    <FieldLabel htmlFor={`seed-${team.id}`} className="text-xs text-muted-foreground">
                      Seed
                    </FieldLabel>
                    <Input id={`seed-${team.id}`} name="seed" type="number" min={1} inputMode="numeric" defaultValue={team.seed ?? ""} className="h-10" />
                  </Field>
                  <Field className="col-span-2 gap-1.5 sm:col-span-1 sm:col-start-2 sm:row-start-1">
                    <FieldLabel htmlFor={`club-${team.id}`} className="text-xs text-muted-foreground">
                      Club
                    </FieldLabel>
                    <Input id={`club-${team.id}`} name="club" defaultValue={team.club} className="h-10" />
                  </Field>
                  <div className="col-span-2 flex items-center gap-2 sm:col-span-1">
                    <Badge variant={team.poolName ? "gold" : "outline"} className="h-6">
                      {team.poolName ?? "No pool"}
                    </Badge>
                    {multi && (
                      <NativeSelect
                        aria-label="Division"
                        id={`div-${team.id}`}
                        name="divisionId"
                        defaultValue={team.divisionId}
                        disabled={lockedTeam(team.divisionId)}
                        wrapperClassName="w-24"
                        className="h-10 text-sm"
                      >
                        {dctx.divisions.map((d) => (
                          <NativeSelectOption key={d.id} value={d.id}>
                            {divisionCode(d)}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    )}
                  </div>
                  <div className="col-span-2 flex gap-2 sm:col-span-1">
                    <SubmitButton variant="outline" size="sm" className="h-10 flex-1" pendingText="Saving…">
                      Save
                    </SubmitButton>
                    <SubmitButton
                      formAction={deleteTeam}
                      variant="outline-destructive"
                      size="icon"
                      pendingText=""
                      confirm={`Delete ${team.name}? This can’t be undone.`}
                      confirmLabel="Delete team"
                      disabled={lockedTeam(team.divisionId)}
                      aria-label={`Delete ${team.name}`}
                    >
                      <Trash2 />
                    </SubmitButton>
                  </div>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <form action={addTeam}>
        <Section title={`Add a team${multi && division ? ` to ${division.name}` : ""}`}>
          <input type="hidden" name="tid" value={t.id} />
          {division && <input type="hidden" name="div" value={division.id} />}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor="new-name">Name</FieldLabel>
              <Input id="new-name" name="name" required />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-club">Club</FieldLabel>
              <Input id="new-club" name="club" />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-seed">Seed</FieldLabel>
              <Input id="new-seed" name="seed" type="number" min={1} inputMode="numeric" />
            </Field>
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor="new-pool">Pool</FieldLabel>
              <NativeSelect id="new-pool" name="poolId" defaultValue="0" disabled={locked}>
                <NativeSelectOption value="0">Unassigned</NativeSelectOption>
                {pools.map((p) => (
                  <NativeSelectOption key={p.id} value={p.id}>
                    {p.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <SubmitButton className="self-start">Add team</SubmitButton>
        </Section>
      </form>

      <ImportTeams tid={t.id} locked={locked} division={division ? { id: division.id, name: division.name } : null} multi={multi} />
    </div>
  );
}
