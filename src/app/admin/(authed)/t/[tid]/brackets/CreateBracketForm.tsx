"use client";

import { useState } from "react";
import { bracketEntrantCount, ordinal } from "@/engine/seeding";
import { nextPowerOfTwo } from "@/engine/bracket";
import { SubmitButton } from "@/components/SubmitButton";
import { createBracketForm } from "./actions";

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
    <form action={createBracketForm} className="card flex flex-col gap-4" id="create">
      <h2 className="text-lg font-semibold">Add a bracket</h2>
      <input type="hidden" name="tid" value={tid} />
      <input type="hidden" name="anchor" value="create" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="field">
          <label htmlFor="b-name">Name</label>
          <input id="b-name" name="name" defaultValue={suggestion.name} required />
        </div>
        <div className="field">
          <label htmlFor="b-source">Seeded from</label>
          <select id="b-source" name="sourceStageId" value={sourceId} onChange={(e) => setSourceId(Number(e.target.value))}>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="b-from">{fromPools ? "From place (in each pool)" : "From place"}</label>
          <input id="b-from" name="from" type="number" min={1} value={from} onChange={(e) => setFrom(Number(e.target.value))} />
        </div>
        <div className="field">
          <label htmlFor="b-to">Through place</label>
          <input id="b-to" name="to" type="number" min={from} value={to} onChange={(e) => setTo(Number(e.target.value))} />
        </div>
        {fromPools && bestOfNextEnabled && (
          <div className="field sm:col-span-2">
            <label htmlFor="b-next">Plus the best {ordinal(to + 1)}-place teams (how many)</label>
            <input id="b-next" name="bestOfNext" type="number" min={0} value={bestOfNext} onChange={(e) => setBestOfNext(Number(e.target.value))} />
            <span className="hint">Compared across pools by match win %, set %, then point ratio.</span>
          </div>
        )}
        <div className="field">
          <label htmlFor="b-format">Match format</label>
          <select id="b-format" name="format" defaultValue="bo3">
            <option value="bo3">Best of 3 (25, 25, 15)</option>
            <option value="bo3_25">Best of 3 (25, 25, 25)</option>
            <option value="one25">1 set to 25</option>
            <option value="two25">2 sets to 25</option>
          </select>
        </div>
        <label className="flex min-h-12 items-center gap-3 self-end">
          <input type="checkbox" name="thirdPlace" className="size-5" />
          Third-place match
        </label>
      </div>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 font-medium">Seeding</legend>
        <label className="flex min-h-12 items-center gap-3">
          <input type="radio" name="seeding" value="fixed" checked={seeding === "fixed"} onChange={() => setSeeding("fixed")} className="size-5" />
          <span>
            Fixed slots
            <span className="hint block">
              Each line is tied to a place ({fromPools ? `1st ${poolNames[0] ?? "Pool A"} → a set match` : "1st, 2nd…"}), so teams see their next
              match before pools finish. Same-pool teams don’t meet in round 1.
            </span>
          </span>
        </label>
        <label className="flex min-h-12 items-center gap-3">
          <input type="radio" name="seeding" value="ranked" checked={seeding === "ranked"} onChange={() => setSeeding("ranked")} className="size-5" />
          <span>
            Ranked across pools
            <span className="hint block">Same-place teams are ordered by match %, set % and point ratio once standings are in.</span>
          </span>
        </label>
      </fieldset>
      <p className="rounded-md bg-diploma px-3 py-2" aria-live="polite">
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
      <SubmitButton disabled={n < 2} pendingText="Creating…">
        Create bracket
      </SubmitButton>
    </form>
  );
}
