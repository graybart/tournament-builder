import { notFound } from "next/navigation";
import { getTournamentSetup } from "@/db/queries";
import { Flash, type FlashParams } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { DirtyForm } from "@/components/admin/DirtyForm";
import { TiebreakerEditor } from "@/components/TiebreakerEditor";
import { deleteTournament } from "../../../actions";
import { addDivision, removeDivision, updateAdvancedFeatures, updateHomePage, updateLock, updateCourts, updateDivision, updatePublicSite, updateTournament } from "./actions";
import { getSiteSettings } from "@/db/site";
import { requireAdmin } from "@/lib/session";
import { isSiteAdmin, listTournamentPeople } from "@/db/accounts";
import { TournamentPeople } from "@/components/admin/TournamentPeople";
import { ReportingSettings } from "@/components/admin/ReportingSettings";
import { db } from "@/db/client";
import { CourtsEditor } from "@/components/CourtsEditor";
import { HomePageEditor } from "@/components/admin/HomePageEditor";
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
  const me = await requireAdmin(t.id);
  const siteAdmin = isSiteAdmin(me.account);
  const people = await listTournamentPeople(t.id);

  return (
    <div className="flex flex-col gap-5">
      <Flash ok={sp.ok} error={sp.error} />

      <DirtyForm action={updateLock} id="lock">
        <Section
          title="Event-day lock"
          description="Lock the tournament on event day so nothing gets moved by accident. While it’s locked, only score reporting, Swiss draws, bracket lines and scoreboard (hub) overrides are allowed."
        >
          <input type="hidden" name="tid" value={t.id} />
          <FieldGroup>
            <SwitchRow
              id="locked"
              name="locked"
              label="Lock the schedule and format"
              description="Blocks changes to the schedule, Tournament Builder, teams, courts, divisions and event settings, and deleting the tournament."
              defaultChecked={!!s.locked}
            />
            <SubmitButton className="self-start">Save lock</SubmitButton>
          </FieldGroup>
        </Section>
      </DirtyForm>

      <DirtyForm action={updateTournament}>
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
            <p className="text-sm text-muted-foreground">
              Pools, Swiss rounds, brackets, scoring and tiebreakers are all set up per division in the{" "}
              <a href={`/admin/t/${t.id}/format`} className="font-semibold text-link underline-offset-2 hover:underline">
                Tournament Builder
              </a>
              .
            </p>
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
      </DirtyForm>

      <DirtyForm action={updatePublicSite} id="public-site">
        <Section title="Public site" description={siteAdmin ? "How this tournament appears to the public, and site-wide settings." : "How this tournament appears to the public."}>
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
            {siteAdmin && (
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
            )}
            <SubmitButton className="self-start">Save public site settings</SubmitButton>
          </FieldGroup>
        </Section>
      </DirtyForm>

      {multi && (
        <Section id="divs-h" title="Divisions" description="The short code shows on badges and match labels (e.g. “18 O”). Usual courts are pre-checked when you generate that division’s schedule.">
          <ul className="flex flex-col gap-3">
            {dctx.divisions.map((d) => (
              <li key={d.id} className="rounded-lg border p-3">
                <DirtyForm action={updateDivision} className="flex flex-col gap-3">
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
                    <SubmitButton size="sm" pendingText="Saving…">
                      Save {divisionCode(d)}
                    </SubmitButton>
                    <Badge variant="secondary">{teamCount(d.id)} teams</Badge>
                  </div>
                </DirtyForm>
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
          <DirtyForm action={addDivision} className="flex flex-col gap-3 rounded-lg border border-dashed p-3">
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
            <SubmitButton className="self-start">
              Add division
            </SubmitButton>
          </DirtyForm>
        </Section>
      )}

      <HomePageEditor tid={t.id} slug={t.slug} initial={s.home} action={updateHomePage} />

      <CourtsEditor tid={t.id} initial={courts.map((c) => ({ id: c.id, name: c.name }))} action={updateCourts} />

      <ReportingSettings tid={t.id} slug={t.slug} settings={s.reporting ?? {}} hasPassword={!!t.reportPasswordHash} />

      <TournamentPeople tid={t.id} siteAdmin={siteAdmin} admins={people.admins} scorers={people.scorers} />

      <DirtyForm action={updateAdvancedFeatures} id="advanced">
        <Section
          title="Advanced features"
          description="Turn on extras for this tournament. Each one you turn on adds its settings to the Advanced Features tab, court by court."
        >
          <input type="hidden" name="tid" value={t.id} />
          <FieldGroup className="group/adv">
            <SwitchRow
              id="streamLinks"
              name="streamLinks"
              label="Stream links"
              description="A live-stream link per court (or per match). Viewers get a Watch button and an Online Streaming page."
              defaultChecked={!!s.streamLinks}
            />
            <SwitchRow
              id="liveScoreboards"
              name="liveScoreboards"
              label="Live scoreboards"
              description="Show each court’s live score: from the court scoreboards through the USB hub at the scorer’s desk, or from another scoring app’s live page, like the iPhone Scoreboard app’s Live Display."
              defaultChecked={!!s.liveScoreboards}
            />
            {/* Only matters with live scoreboards; follows that switch as you flip it. */}
            <div className="group-has-[#liveScoreboards[data-state=unchecked]]/adv:hidden">
            <SwitchRow
              id="autoLive"
              name="autoLive"
              label="Start matches from the scoreboard"
              description="With live scoreboards on: when a court’s scoreboard records the first point of its match, mark that match Live (records the real start time). Results are never finalized automatically."
              defaultChecked={s.autoLive !== false}
            />
            </div>
            <div className="group-has-[#liveScoreboards[data-state=unchecked]]/adv:hidden">
              <SwitchRow
                id="hubScorers"
                name="hubScorers"
                label="Scorers can run the hub"
                description={
                  <>
                    Scorer accounts (Settings → People) can open the hub page at /report/{t.slug}/hub and keep it running, for example on a spare computer at the
                    scorer&rsquo;s desk. They can&rsquo;t change which match a court scores, swap sides, confirm results or send device commands.
                  </>
                }
                defaultChecked={!!s.hubScorers}
              />
            </div>
            <SubmitButton className="self-start">Save advanced features</SubmitButton>
          </FieldGroup>
        </Section>
      </DirtyForm>

      {siteAdmin && (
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
      )}
    </div>
  );
}
