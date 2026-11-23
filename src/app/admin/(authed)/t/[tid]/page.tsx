import { notFound } from "next/navigation";
import { getTournamentSetup } from "@/db/queries";
import { Flash, type FlashParams } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { TiebreakerEditor } from "@/components/TiebreakerEditor";
import { deleteTournament } from "../../../actions";
import { addDivision, removeDivision, updateCourts, updateDivision, updatePoolStage, updatePublicSite, updateTournament } from "./actions";
import { getSiteSettings } from "@/db/site";
import { db } from "@/db/client";
import { CourtsEditor } from "@/components/CourtsEditor";
import { divisionCode, getDivisionContext } from "@/lib/division";
import type { PoolStageConfig } from "@/engine/types";
import { CheckItem, Section, SwitchRow } from "@/components/admin/bits";
import { Badge } from "@/components/ui/badge";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";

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
  const site = await getSiteSettings(db);

  return (
    <div className="flex flex-col gap-5">
      <Flash ok={sp.ok} error={sp.error} />

      <form action={updateTournament}>
        <Section title="Event" description="Name, dates and how the tournament runs.">
          <input type="hidden" name="tid" value={t.id} />
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="name">Name</FieldLabel>
              <Input id="name" name="name" defaultValue={t.name} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="venue">Venue</FieldLabel>
              <Input id="venue" name="venue" defaultValue={t.venue} />
            </Field>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="startDate">Start date</FieldLabel>
                <Input id="startDate" name="startDate" type="date" defaultValue={t.startDate} required />
              </Field>
              <Field>
                <FieldLabel htmlFor="endDate">End date</FieldLabel>
                <Input id="endDate" name="endDate" type="date" defaultValue={t.endDate} />
              </Field>
            </div>
            <FieldSet className="gap-2">
              <FieldLegend className="mb-0 text-sm">Stages</FieldLegend>
              <RadioGroup name="format" defaultValue={s.format} className="gap-2">
                {[
                  ["pool_bracket", "Pools → bracket"],
                  ["pool_swiss_bracket", "Pools → Swiss rounds → bracket"],
                ].map(([v, l]) => (
                  <Label key={v} htmlFor={`fmt-${v}`} className="flex min-h-11 items-center gap-3 rounded-lg border px-3 font-medium has-[[data-state=checked]]:border-primary/50 has-[[data-state=checked]]:bg-accent">
                    <RadioGroupItem id={`fmt-${v}`} value={v!} />
                    {l}
                  </Label>
                ))}
              </RadioGroup>
            </FieldSet>
            <SwitchRow
              id="advanceBestThirds"
              name="advanceBestThirds"
              defaultChecked={s.advanceBestThirds}
              label="Allow “best next-place teams” to advance across pools"
              description="Compared by set ratio, then point ratio, so uneven pools stay fair."
            />
            <SwitchRow
              id="multiDivision"
              name="multiDivision"
              defaultChecked={!!s.multiDivision}
              label="Several divisions in this tournament"
              description="Adds a division picker here and on the public site. Leave off for a single division."
            />
            <Field>
              <FieldLabel htmlFor="about">About this event</FieldLabel>
              <Textarea id="about" name="about" rows={6} defaultValue={t.about} placeholder={"Location, contacts, rules, parking…\nLinks like https://example.com become clickable."} />
              <FieldDescription>Shown on the public “About Event” page.</FieldDescription>
            </Field>
            <SubmitButton className="self-start">Save event settings</SubmitButton>
          </FieldGroup>
        </Section>
      </form>

      <form action={updatePublicSite} id="public-site">
        <Section title="Public site" description="How this tournament appears to the public, and site-wide settings.">
          <input type="hidden" name="tid" value={t.id} />
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="slug">Public link name</FieldLabel>
              <Input id="slug" name="slug" defaultValue={t.slug} pattern="[a-z0-9\-]+" />
              <FieldDescription>Public pages live at /{t.slug}. Lowercase letters, numbers, dashes.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="logoUrl">Logo image link (optional)</FieldLabel>
              <Input id="logoUrl" name="logoUrl" type="url" inputMode="url" placeholder="https://…/logo.png" defaultValue={t.logoUrl} />
            </Field>
            <FieldSet className="gap-3 rounded-lg border border-dashed p-3">
              <FieldLegend className="mb-0 text-sm">
                Every tournament <Badge variant="secondary">Site-wide</Badge>
              </FieldLegend>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="staleAfterMinutes">Stale warning after (minutes)</FieldLabel>
                  <Input id="staleAfterMinutes" name="staleAfterMinutes" type="number" min={1} max={60} defaultValue={site.staleAfterMinutes} />
                  <FieldDescription>Public pages warn when they haven’t refreshed for this long.</FieldDescription>
                </Field>
                <Field>
                  <FieldLabel htmlFor="defaultMatchMinutes">Default minutes per match</FieldLabel>
                  <Input id="defaultMatchMinutes" name="defaultMatchMinutes" type="number" min={5} max={600} defaultValue={site.defaultMatchMinutes} />
                  <FieldDescription>For time estimates when a match doesn’t set its own length (set per stage or round in the Tournament Builder, or per match on the Schedule tab).</FieldDescription>
                </Field>
              </div>
            </FieldSet>
            <SubmitButton className="self-start">Save public site settings</SubmitButton>
          </FieldGroup>
        </Section>
      </form>

      {multi && (
        <Section id="divs-h" title="Divisions" description="The short code shows on badges and match labels (e.g. “18 O”). Usual courts are pre-checked when you generate that division’s schedule.">
          <ul className="flex flex-col gap-3">
            {dctx.divisions.map((d) => (
              <li key={d.id} className="rounded-lg border p-3">
                <form action={updateDivision} className="flex flex-col gap-3">
                  <input type="hidden" name="tid" value={t.id} />
                  <input type="hidden" name="id" value={d.id} />
                  <div className="grid grid-cols-[1fr_7rem] gap-2">
                    <Field className="gap-1.5">
                      <FieldLabel htmlFor={`dn-${d.id}`}>Name</FieldLabel>
                      <Input id={`dn-${d.id}`} name="name" defaultValue={d.name} required />
                    </Field>
                    <Field className="gap-1.5">
                      <FieldLabel htmlFor={`dc-${d.id}`}>Code</FieldLabel>
                      <Input id={`dc-${d.id}`} name="code" defaultValue={d.code} maxLength={12} placeholder={d.name.slice(0, 6)} />
                    </Field>
                  </div>
                  <FieldSet className="gap-2">
                    <FieldLegend className="mb-0 text-sm">Usual courts</FieldLegend>
                    <div className="flex flex-wrap gap-2">
                      {courts.map((c) => (
                        <CheckItem key={c.id} id={`dcourt-${d.id}-${c.id}`} name="courtIds" value={c.id} label={c.name} defaultChecked={d.courtIds.includes(c.id)} />
                      ))}
                    </div>
                  </FieldSet>
                  <div className="flex flex-wrap items-center gap-2">
                    <SubmitButton variant="outline" size="sm" pendingText="Saving…">
                      Save {divisionCode(d)}
                    </SubmitButton>
                    <Badge variant="secondary">{teamCount(d.id)} teams</Badge>
                  </div>
                </form>
                <form action={removeDivision} className="mt-2">
                  <input type="hidden" name="tid" value={t.id} />
                  <input type="hidden" name="id" value={d.id} />
                  <SubmitButton
                    variant="outline-destructive"
                    size="sm"
                    pendingText="Deleting…"
                    disabled={teamCount(d.id) > 0 || dctx.divisions.length === 1}
                    confirm={`Delete the ${d.name} division? This can’t be undone.`}
                    confirmLabel="Delete division"
                  >
                    Delete division
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
          <form action={addDivision} className="flex flex-col gap-3 rounded-lg border border-dashed p-3">
            <h3 className="font-semibold">Add a division</h3>
            <input type="hidden" name="tid" value={t.id} />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_7rem_7rem]">
              <Field className="gap-1.5">
                <FieldLabel htmlFor="nd-name">Name</FieldLabel>
                <Input id="nd-name" name="name" required placeholder="16 Club" />
              </Field>
              <Field className="gap-1.5">
                <FieldLabel htmlFor="nd-code">Code</FieldLabel>
                <Input id="nd-code" name="code" maxLength={12} placeholder="16 C" />
              </Field>
              <Field className="gap-1.5">
                <FieldLabel htmlFor="nd-pools">Pools</FieldLabel>
                <Input id="nd-pools" name="poolCount" type="number" min={0} max={64} defaultValue={2} inputMode="numeric" />
              </Field>
            </div>
            <SubmitButton variant="outline" className="self-start">
              Add division
            </SubmitButton>
          </form>
        </Section>
      )}

      {poolStage && poolConfig && (
        <form action={updatePoolStage}>
          <Section title={`Pool play format${multi && division ? ` — ${division.name}` : ""}`}>
            <input type="hidden" name="tid" value={t.id} />
            {division && <input type="hidden" name="div" value={division.id} />}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="mode">Match type</FieldLabel>
                <NativeSelect id="mode" name="mode" defaultValue={poolStage.matchFormat.mode}>
                  <NativeSelectOption value="fixed_sets">Fixed number of sets (splits allowed)</NativeSelectOption>
                  <NativeSelectOption value="best_of">Best of N</NativeSelectOption>
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="sets">Sets</FieldLabel>
                <Input id="sets" name="sets" type="number" min={1} max={7} defaultValue={poolStage.matchFormat.sets} />
              </Field>
              <Field>
                <FieldLabel htmlFor="targets">Points per set</FieldLabel>
                <Input id="targets" name="targets" defaultValue={poolStage.matchFormat.targets.join(",")} inputMode="numeric" />
                <FieldDescription>e.g. 25,25 or 25,25,15. The last number repeats.</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="winBy">Win by</FieldLabel>
                <Input id="winBy" name="winBy" type="number" min={1} max={5} defaultValue={poolStage.matchFormat.winBy} />
              </Field>
              <Field>
                <FieldLabel htmlFor="roundRobin">Round robin</FieldLabel>
                <NativeSelect id="roundRobin" name="roundRobin" defaultValue={poolConfig.roundRobin}>
                  <NativeSelectOption value="full">Full</NativeSelectOption>
                  <NativeSelectOption value="partial">Partial</NativeSelectOption>
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="matchesPerTeam">Matches per team (partial only)</FieldLabel>
                <Input id="matchesPerTeam" name="matchesPerTeam" type="number" min={1} max={20} defaultValue={poolConfig.matchesPerTeam ?? 3} />
              </Field>
            </div>
            <TiebreakerEditor name="tiebreakers" initial={poolConfig.tiebreakers} />
            <SubmitButton className="self-start">Save pool format</SubmitButton>
          </Section>
        </form>
      )}

      <CourtsEditor tid={t.id} initial={courts.map((c) => ({ id: c.id, name: c.name, streamUrl: c.streamUrl }))} action={updateCourts} />

      <form action={deleteTournament}>
        <Section title="Delete tournament" tone="danger" description="Removes every team, match and score in it. This can’t be undone.">
          <input type="hidden" name="id" value={t.id} />
          <Field>
            <FieldLabel htmlFor="confirmName">Type “{t.name}” to confirm</FieldLabel>
            <Input id="confirmName" name="confirmName" autoComplete="off" />
          </Field>
          <SubmitButton
            variant="destructive"
            className="self-start"
            pendingText="Deleting…"
            confirm={`Delete “${t.name}” and every team, match and score in it? This can’t be undone.`}
            confirmLabel="Delete tournament"
          >
            Delete permanently
          </SubmitButton>
        </Section>
      </form>
    </div>
  );
}
