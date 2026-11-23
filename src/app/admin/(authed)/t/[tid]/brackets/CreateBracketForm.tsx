"use client";

import { useState } from "react";
import { bracketEntrantCount, ordinal } from "@/engine/seeding";
import { nextPowerOfTwo } from "@/engine/bracket";
import { SubmitButton } from "@/components/SubmitButton";
import { createBracketForm } from "./actions";
import { Section } from "@/components/admin/bits";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

export function CreateBracketForm({
  tid,
  sources,
  poolSizes,
  swissTeams,
  bestOfNextEnabled,
  suggestion,
  poolNames,
}: {
  poolNames: string[];
  tid: number;
  sources: { id: number; name: string; type: "pool" | "swiss" }[];
  poolSizes: number[];
  swissTeams: number;
  bestOfNextEnabled: boolean;
  suggestion: { name: string; from: number; to: number };
}) {
  const [sourceId, setSourceId] = useState(sources[sources.length - 1]?.id ?? 0);
  const [from, setFrom] = useState(suggestion.from);
  const [to, setTo] = useState(suggestion.to);
  const [bestOfNext, setBestOfNext] = useState(0);
  const [seeding, setSeeding] = useState<"fixed" | "ranked">("fixed");
  const source = sources.find((s) => s.id === sourceId);
  const fromPools = source?.type === "pool";
  const n = fromPools
    ? bracketEntrantCount(poolSizes, { from, to, bestOfNext: bestOfNextEnabled ? bestOfNext : 0 })
    : Math.max(0, Math.min(to, swissTeams) - from + 1);
  const size = n >= 2 ? nextPowerOfTwo(n) : 0;

  return (
    <form action={createBracketForm} id="create">
      <Section title="Add a bracket">
        <input type="hidden" name="tid" value={tid} />
        <input type="hidden" name="anchor" value="create" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field className="gap-1.5">
            <FieldLabel htmlFor="b-name">Name</FieldLabel>
            <Input id="b-name" name="name" defaultValue={suggestion.name} required />
          </Field>
          <Field className="gap-1.5">
            <FieldLabel htmlFor="b-source">Seeded from</FieldLabel>
            <NativeSelect id="b-source" name="sourceStageId" value={sourceId} onChange={(e) => setSourceId(Number(e.target.value))}>
              {sources.map((s) => (
                <NativeSelectOption key={s.id} value={s.id}>
                  {s.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field className="gap-1.5">
            <FieldLabel htmlFor="b-from">{fromPools ? "From place (in each pool)" : "From place"}</FieldLabel>
            <Input id="b-from" name="from" type="number" min={1} value={from} onChange={(e) => setFrom(Number(e.target.value))} />
          </Field>
          <Field className="gap-1.5">
            <FieldLabel htmlFor="b-to">Through place</FieldLabel>
            <Input id="b-to" name="to" type="number" min={from} value={to} onChange={(e) => setTo(Number(e.target.value))} />
          </Field>
          {fromPools && bestOfNextEnabled && (
            <Field className="gap-1.5 sm:col-span-2">
              <FieldLabel htmlFor="b-next">Plus the best {ordinal(to + 1)}-place teams (how many)</FieldLabel>
              <Input id="b-next" name="bestOfNext" type="number" min={0} value={bestOfNext} onChange={(e) => setBestOfNext(Number(e.target.value))} />
              <FieldDescription>Compared across pools by match win %, set %, then point ratio.</FieldDescription>
            </Field>
          )}
          <Field className="gap-1.5">
            <FieldLabel htmlFor="b-format">Match format</FieldLabel>
            <NativeSelect id="b-format" name="format" defaultValue="bo3">
              <NativeSelectOption value="bo3">Best of 3 (25, 25, 15)</NativeSelectOption>
              <NativeSelectOption value="bo3_25">Best of 3 (25, 25, 25)</NativeSelectOption>
              <NativeSelectOption value="one25">1 set to 25</NativeSelectOption>
              <NativeSelectOption value="two25">2 sets to 25</NativeSelectOption>
            </NativeSelect>
          </Field>
          <Label htmlFor="b-third" className="flex min-h-11 items-center gap-3 self-end rounded-lg border px-3 font-medium">
            <Checkbox id="b-third" name="thirdPlace" />
            Third-place match
          </Label>
        </div>
        <FieldSet className="gap-2">
          <FieldLegend className="mb-0 text-sm">Seeding</FieldLegend>
          <RadioGroup name="seeding" value={seeding} onValueChange={(v) => setSeeding(v as "fixed" | "ranked")} className="gap-2">
            <Label htmlFor="seed-fixed" className="flex items-start gap-3 rounded-lg border p-3 font-medium has-[[data-state=checked]]:border-primary/50 has-[[data-state=checked]]:bg-accent">
              <RadioGroupItem id="seed-fixed" value="fixed" className="mt-0.5" />
              <span className="flex flex-col gap-1 leading-snug">
                Fixed slots
                <span className="text-sm font-normal text-muted-foreground">
                  Each line is tied to a place ({fromPools ? `1st ${poolNames[0] ?? "Pool A"} → a set match` : "1st, 2nd…"}), so teams see their next match before pools finish. Same-pool teams
                  don’t meet in round 1.
                </span>
              </span>
            </Label>
            <Label htmlFor="seed-ranked" className="flex items-start gap-3 rounded-lg border p-3 font-medium has-[[data-state=checked]]:border-primary/50 has-[[data-state=checked]]:bg-accent">
              <RadioGroupItem id="seed-ranked" value="ranked" className="mt-0.5" />
              <span className="flex flex-col gap-1 leading-snug">
                Ranked across pools
                <span className="text-sm font-normal text-muted-foreground">Same-place teams are ordered by match %, set % and point ratio once standings are in.</span>
              </span>
            </Label>
          </RadioGroup>
        </FieldSet>
        <p className="rounded-lg bg-muted px-3 py-2 text-sm" aria-live="polite">
          {n >= 2 ? (
            <>
              <strong>{n} teams</strong>
              {fromPools ? ` (${from === to ? ordinal(from) : `${ordinal(from)}–${ordinal(to)}`} from each pool${bestOfNextEnabled && bestOfNext ? ` + best ${bestOfNext}` : ""})` : ""} ·{" "}
              {size - n > 0 ? `${size - n} bye${size - n > 1 ? "s" : ""} for the top seeds · ` : ""}
              {n - 1} matches
            </>
          ) : (
            "Fewer than 2 teams would qualify."
          )}
        </p>
        <SubmitButton disabled={n < 2} pendingText="Creating…" className="self-start">
          Create bracket
        </SubmitButton>
      </Section>
    </form>
  );
}
