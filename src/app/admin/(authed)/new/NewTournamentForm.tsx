"use client";

import { useMemo, useState } from "react";
import { createTournament } from "../../actions";
import { SubmitButton } from "@/components/SubmitButton";
import { poolSizes, roundRobinMatchCount } from "@/engine/pools";
import { parseTeamList } from "@/engine/csv";
import { Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Section } from "@/components/admin/bits";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

/** A radio option styled as a selectable row. */
function Choice({ id, value, children }: { id: string; value: string; children: React.ReactNode }) {
  return (
    <Label htmlFor={id} className="flex min-h-11 items-center gap-3 rounded-lg border px-3 font-medium has-[[data-state=checked]]:border-primary/50 has-[[data-state=checked]]:bg-accent">
      <RadioGroupItem id={id} value={value} />
      {children}
    </Label>
  );
}

function describeSizes(sizes: number[]): string {
  const counts = new Map<number, number>();
  for (const s of sizes) counts.set(s, (counts.get(s) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([size, n]) => `${n} pool${n > 1 ? "s" : ""} of ${size}`)
    .join(", ");
}

interface Div {
  name: string;
  code: string;
  teams: number;
  pools: number;
}

export function NewTournamentForm({ today }: { today: string }) {
  const [teamCount, setTeamCount] = useState(24);
  const [poolCount, setPoolCount] = useState(6);
  const [roundRobin, setRoundRobin] = useState<"full" | "partial">("full");
  const [teamsText, setTeamsText] = useState("");
  const [multi, setMulti] = useState(false);
  const [divs, setDivs] = useState<Div[]>([
    { name: "Men's Open", code: "M", teams: 24, pools: 6 },
    { name: "Women's Open", code: "W", teams: 12, pools: 3 },
  ]);
  const setDiv = (i: number, patch: Partial<Div>) =>
    setDivs((list) => list.map((d, k) => (k === i ? { ...d, ...patch } : d)));

  const parsed = useMemo(() => parseTeamList(teamsText), [teamsText]);
  const effectiveTeams = Math.max(teamCount, parsed.rows.length);
  const summary = useMemo(() => {
    if (poolCount < 1 || effectiveTeams < 2 || poolCount > effectiveTeams)
      return null;
    const sizes = poolSizes(effectiveTeams, poolCount);
    const matches = sizes.reduce((n, s) => n + roundRobinMatchCount(s), 0);
    return { text: describeSizes(sizes), matches };
  }, [effectiveTeams, poolCount]);
  const divSummaries = divs.map((d) => {
    if (!d.name.trim()) return { ok: false, text: "Needs a name." };
    if (d.pools < 1 || d.teams < 2 || d.pools > d.teams)
      return {
        ok: false,
        text: "Need at least one pool and no more pools than teams.",
      };
    const sizes = poolSizes(d.teams, d.pools);
    return {
      ok: true,
      text: `${describeSizes(sizes)} · ${sizes.reduce((n, s) => n + roundRobinMatchCount(s), 0)} pool matches`,
    };
  });
  const valid = multi
    ? divs.length > 0 && divSummaries.every((x) => x.ok)
    : !!summary;

  return (
    <form action={createTournament} className="flex flex-col gap-5">
      <Section title="Event">
        <Field>
          <FieldLabel htmlFor="name">Tournament name</FieldLabel>
          <Input id="name" name="name" required placeholder="GT Classic" />
        </Field>
        <Field>
          <FieldLabel htmlFor="venue">Venue</FieldLabel>
          <Input id="venue" name="venue" placeholder="CRC Gym, Georgia Tech" />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="startDate">Start date</FieldLabel>
            <Input id="startDate" name="startDate" type="date" required defaultValue={today} />
          </Field>
          <Field>
            <FieldLabel htmlFor="endDate">End date</FieldLabel>
            <Input id="endDate" name="endDate" type="date" />
            <FieldDescription>Leave blank for a one-day event.</FieldDescription>
          </Field>
        </div>
      </Section>

      <Section title="Size" description="You can rename courts, move teams between pools, and add or remove pools afterward.">
        <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
          <Label htmlFor="multiDivision" className="leading-snug">
            Several divisions (e.g. Men’s and Women’s)
          </Label>
          <Switch id="multiDivision" name="multiDivision" checked={multi} onCheckedChange={setMulti} />
        </div>
        {multi && <input type="hidden" name="divisionsJson" value={JSON.stringify(divs)} />}
        {multi ? (
          <div className="flex flex-col gap-3">
            {divs.map((d, i) => (
              <FieldSet key={i} className="gap-3 rounded-lg border p-3">
                <FieldLegend className="mb-0 px-1 text-sm">Division {i + 1}</FieldLegend>
                <div className="grid grid-cols-[1fr_5.5rem] gap-3">
                  <Field className="gap-1.5">
                    <FieldLabel htmlFor={`dname${i}`}>Name</FieldLabel>
                    <Input id={`dname${i}`} value={d.name} onChange={(e) => setDiv(i, { name: e.target.value })} />
                  </Field>
                  <Field className="gap-1.5">
                    <FieldLabel htmlFor={`dcode${i}`}>Code</FieldLabel>
                    <Input id={`dcode${i}`} value={d.code} maxLength={12} onChange={(e) => setDiv(i, { code: e.target.value })} />
                  </Field>
                  <Field className="gap-1.5">
                    <FieldLabel htmlFor={`dteams${i}`}>Teams</FieldLabel>
                    <Input id={`dteams${i}`} type="number" inputMode="numeric" min={2} max={256} value={d.teams} onChange={(e) => setDiv(i, { teams: Number(e.target.value) })} />
                  </Field>
                  <Field className="gap-1.5">
                    <FieldLabel htmlFor={`dpools${i}`}>Pools</FieldLabel>
                    <Input id={`dpools${i}`} type="number" inputMode="numeric" min={1} max={64} value={d.pools} onChange={(e) => setDiv(i, { pools: Number(e.target.value) })} />
                  </Field>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className={cn("text-sm", divSummaries[i]!.ok ? "text-muted-foreground" : "text-destructive")} aria-live="polite">
                    {divSummaries[i]!.text}
                  </p>
                  {divs.length > 1 && (
                    <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setDivs((l) => l.filter((_, k) => k !== i))}>
                      <Trash2 /> Remove
                    </Button>
                  )}
                </div>
              </FieldSet>
            ))}
            <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => setDivs((l) => [...l, { name: "", code: "", teams: 12, pools: 3 }])}>
              <Plus /> Add division
            </Button>
            <Field className="max-w-40">
              <FieldLabel htmlFor="courtCount">Courts (shared)</FieldLabel>
              <Input id="courtCount" name="courtCount" type="number" inputMode="numeric" min={1} max={64} required defaultValue={9} />
            </Field>
            <p className="text-sm text-muted-foreground">Codes are short labels shown on schedules (“M”, “W”, “18O”). Pick each division’s usual courts in Settings.</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-3">
              <Field className="gap-1.5">
                <FieldLabel htmlFor="teamCount">Teams</FieldLabel>
                <Input id="teamCount" name="teamCount" type="number" inputMode="numeric" min={2} max={256} required value={teamCount} onChange={(e) => setTeamCount(Number(e.target.value))} />
              </Field>
              <Field className="gap-1.5">
                <FieldLabel htmlFor="poolCount">Pools</FieldLabel>
                <Input id="poolCount" name="poolCount" type="number" inputMode="numeric" min={1} max={64} required value={poolCount} onChange={(e) => setPoolCount(Number(e.target.value))} />
              </Field>
              <Field className="gap-1.5">
                <FieldLabel htmlFor="courtCount">Courts</FieldLabel>
                <Input id="courtCount" name="courtCount" type="number" inputMode="numeric" min={1} max={64} required defaultValue={6} />
              </Field>
            </div>
            <p className="rounded-lg bg-muted px-3 py-2 text-sm" aria-live="polite">
              {summary ? (
                <>
                  <strong>{summary.text}</strong> · {roundRobin === "full" ? `${summary.matches} pool matches` : "partial round robin"}
                </>
              ) : (
                "Need at least one pool and no more pools than teams."
              )}
            </p>
          </>
        )}
      </Section>

      <Section title="Format">
        <FieldSet className="gap-2">
          <FieldLegend className="mb-0 text-sm">Stages</FieldLegend>
          <RadioGroup name="format" defaultValue="pool_bracket" className="gap-2">
            <Choice id="f-pb" value="pool_bracket">
              Pools → bracket
            </Choice>
            <Choice id="f-psb" value="pool_swiss_bracket">
              Pools → Swiss rounds → bracket
            </Choice>
          </RadioGroup>
        </FieldSet>
        <FieldSet className="gap-2">
          <FieldLegend className="mb-0 text-sm">Pool match format</FieldLegend>
          <RadioGroup name="poolFormat" defaultValue="2sets" className="gap-2">
            <Choice id="pf-2" value="2sets">
              2 sets to 25 (splits allowed, ranked by sets then points)
            </Choice>
            <Choice id="pf-3" value="bo3">
              Best of 3 (25, 25, 15)
            </Choice>
          </RadioGroup>
        </FieldSet>
        <FieldSet className="gap-2">
          <FieldLegend className="mb-0 text-sm">Round robin</FieldLegend>
          <RadioGroup name="roundRobin" value={roundRobin} onValueChange={(v) => setRoundRobin(v as "full" | "partial")} className="gap-2">
            <Choice id="rr-full" value="full">
              Full (everyone plays everyone in their pool)
            </Choice>
            <Choice id="rr-partial" value="partial">
              Partial
            </Choice>
          </RadioGroup>
          {roundRobin === "partial" && (
            <Field className="ml-8 max-w-48 gap-1.5">
              <FieldLabel htmlFor="matchesPerTeam">Matches per team</FieldLabel>
              <Input id="matchesPerTeam" name="matchesPerTeam" type="number" min={1} max={20} defaultValue={3} />
            </Field>
          )}
        </FieldSet>
      </Section>

      <Section
        title="Teams (optional)"
        description={
          <>
            Paste one team per line, or CSV/spreadsheet columns: <code>name, club, seed</code>
            {multi && (
              <>
                {" "}
                with a header row and a <code>division</code> column (name or code)
              </>
            )}
            . List order is used as the seed when no seed is given. Missing teams become “Team N” placeholders you can rename later.
          </>
        }
      >
        <Textarea
          name="teams"
          rows={8}
          value={teamsText}
          onChange={(e) => setTeamsText(e.target.value)}
          aria-label="Teams"
          placeholder={"Name,Club,Seed\nA5 16 Black,A5,1\nVision 16 Elite,Vision,2"}
          className="min-h-40 font-mono text-sm"
        />
        {teamsText.trim() && (
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {parsed.rows.length} team{parsed.rows.length === 1 ? "" : "s"} recognized
            {!multi && parsed.rows.length > teamCount ? ` (more than ${teamCount}; all will be added)` : ""}.
            {parsed.errors.length > 0 && <span className="text-destructive"> {parsed.errors.map((e) => `Line ${e.line}: ${e.message}`).join(" ")}</span>}
          </p>
        )}
      </Section>

      <SubmitButton size="lg" pendingText="Creating…" disabled={!valid}>
        Create tournament
      </SubmitButton>
    </form>
  );
}
