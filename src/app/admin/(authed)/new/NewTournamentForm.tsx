"use client";

import { useMemo, useState } from "react";
import { createTournament } from "../../actions";
import { SubmitButton } from "@/components/SubmitButton";
import { poolSizes, roundRobinMatchCount } from "@/engine/pools";
import { parseTeamList } from "@/engine/csv";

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
    <form action={createTournament} className="flex flex-col gap-6">
      <section className="card flex flex-col gap-4">
        <h2 className="text-lg font-semibold">Event</h2>
        <div className="field">
          <label htmlFor="name">Tournament name</label>
          <input id="name" name="name" required placeholder="GT Classic" />
        </div>
        <div className="field">
          <label htmlFor="venue">Venue</label>
          <input id="venue" name="venue" placeholder="CRC Gym, Georgia Tech" />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="field">
            <label htmlFor="startDate">Start date</label>
            <input
              id="startDate"
              name="startDate"
              type="date"
              required
              defaultValue={today}
            />
          </div>
          <div className="field">
            <label htmlFor="endDate">End date</label>
            <input id="endDate" name="endDate" type="date" />
            <span className="hint">Leave blank for a one-day event.</span>
          </div>
        </div>
      </section>

      <section className="card flex flex-col gap-4">
        <h2 className="text-lg font-semibold">Size</h2>
        <label className="flex min-h-12 items-center gap-3">
          <input
            type="checkbox"
            name="multiDivision"
            checked={multi}
            onChange={(e) => setMulti(e.target.checked)}
            className="size-5"
          />
          Several divisions (e.g. Men’s and Women’s)
        </label>
        {multi && (
          <input
            type="hidden"
            name="divisionsJson"
            value={JSON.stringify(divs)}
          />
        )}
        {multi ? (
          <div className="flex flex-col gap-3">
            {divs.map((d, i) => (
              <fieldset
                key={i}
                className="rounded-md border border-navy/15 p-3"
              >
                <legend className="px-1 text-sm font-medium">
                  Division {i + 1}
                </legend>
                <div className="grid grid-cols-[1fr_5rem] gap-3">
                  <div className="field">
                    <label htmlFor={`dname${i}`}>Name</label>
                    <input
                      id={`dname${i}`}
                      value={d.name}
                      onChange={(e) => setDiv(i, { name: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`dcode${i}`}>Code</label>
                    <input
                      id={`dcode${i}`}
                      value={d.code}
                      maxLength={12}
                      onChange={(e) => setDiv(i, { code: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`dteams${i}`}>Teams</label>
                    <input
                      id={`dteams${i}`}
                      type="number"
                      inputMode="numeric"
                      min={2}
                      max={256}
                      value={d.teams}
                      onChange={(e) =>
                        setDiv(i, { teams: Number(e.target.value) })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`dpools${i}`}>Pools</label>
                    <input
                      id={`dpools${i}`}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={64}
                      value={d.pools}
                      onChange={(e) =>
                        setDiv(i, { pools: Number(e.target.value) })
                      }
                    />
                  </div>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <p
                    className={`text-sm ${divSummaries[i]!.ok ? "" : "text-azalea"}`}
                    aria-live="polite"
                  >
                    {divSummaries[i]!.text}
                  </p>
                  {divs.length > 1 && (
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() =>
                        setDivs((l) => l.filter((_, k) => k !== i))
                      }
                    >
                      Remove
                    </button>
                  )}
                </div>
              </fieldset>
            ))}
            <button
              type="button"
              className="btn-secondary btn-sm self-start"
              onClick={() =>
                setDivs((l) => [
                  ...l,
                  { name: "", code: "", teams: 12, pools: 3 },
                ])
              }
            >
              + Add division
            </button>
            <div className="field max-w-40">
              <label htmlFor="courtCount">Courts (shared)</label>
              <input
                id="courtCount"
                name="courtCount"
                type="number"
                inputMode="numeric"
                min={1}
                max={64}
                required
                defaultValue={9}
              />
            </div>
            <p className="hint">
              Codes are short labels shown on schedules (“M”, “W”, “18O”). Pick
              each division’s usual courts in Settings.
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-3">
              <div className="field">
                <label htmlFor="teamCount">Teams</label>
                <input
                  id="teamCount"
                  name="teamCount"
                  type="number"
                  inputMode="numeric"
                  min={2}
                  max={256}
                  required
                  value={teamCount}
                  onChange={(e) => setTeamCount(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <label htmlFor="poolCount">Pools</label>
                <input
                  id="poolCount"
                  name="poolCount"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={64}
                  required
                  value={poolCount}
                  onChange={(e) => setPoolCount(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <label htmlFor="courtCount">Courts</label>
                <input
                  id="courtCount"
                  name="courtCount"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={64}
                  required
                  defaultValue={6}
                />
              </div>
            </div>
            <p className="rounded-md bg-diploma px-3 py-2" aria-live="polite">
              {summary ? (
                <>
                  <strong>{summary.text}</strong> ·{" "}
                  {roundRobin === "full"
                    ? `${summary.matches} pool matches`
                    : "partial round robin"}
                </>
              ) : (
                "Need at least one pool and no more pools than teams."
              )}
            </p>
          </>
        )}
        <p className="hint">
          You can rename courts, move teams between pools, and add or remove
          pools afterward.
        </p>
      </section>

      <section className="card flex flex-col gap-4">
        <h2 className="text-lg font-semibold">Format</h2>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-medium">Stages</legend>
          <label className="flex min-h-12 items-center gap-3">
            <input
              type="radio"
              name="format"
              value="pool_bracket"
              defaultChecked
              className="size-5"
            />
            Pools → bracket
          </label>
          <label className="flex min-h-12 items-center gap-3">
            <input
              type="radio"
              name="format"
              value="pool_swiss_bracket"
              className="size-5"
            />
            Pools → Swiss rounds → bracket
          </label>
        </fieldset>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-medium">Pool match format</legend>
          <label className="flex min-h-12 items-center gap-3">
            <input
              type="radio"
              name="poolFormat"
              value="2sets"
              defaultChecked
              className="size-5"
            />
            2 sets to 25 (splits allowed, ranked by sets then points)
          </label>
          <label className="flex min-h-12 items-center gap-3">
            <input
              type="radio"
              name="poolFormat"
              value="bo3"
              className="size-5"
            />
            Best of 3 (25, 25, 15)
          </label>
        </fieldset>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-medium">Round robin</legend>
          <label className="flex min-h-12 items-center gap-3">
            <input
              type="radio"
              name="roundRobin"
              value="full"
              checked={roundRobin === "full"}
              onChange={() => setRoundRobin("full")}
              className="size-5"
            />
            Full (everyone plays everyone in their pool)
          </label>
          <label className="flex min-h-12 items-center gap-3">
            <input
              type="radio"
              name="roundRobin"
              value="partial"
              checked={roundRobin === "partial"}
              onChange={() => setRoundRobin("partial")}
              className="size-5"
            />
            Partial
          </label>
          {roundRobin === "partial" && (
            <div className="field ml-8 max-w-48">
              <label htmlFor="matchesPerTeam">Matches per team</label>
              <input
                id="matchesPerTeam"
                name="matchesPerTeam"
                type="number"
                min={1}
                max={20}
                defaultValue={3}
              />
            </div>
          )}
        </fieldset>
      </section>

      <section className="card flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Teams (optional)</h2>
        <p className="hint">
          Paste one team per line, or CSV/spreadsheet columns:{" "}
          <code>name, club, seed</code>
          {multi && (
            <>
              {" "}
              with a header row and a <code>division</code> column (name or
              code)
            </>
          )}
          . List order is used as the seed when no seed is given. Missing teams
          become “Team N” placeholders you can rename later.
        </p>
        <textarea
          name="teams"
          rows={8}
          value={teamsText}
          onChange={(e) => setTeamsText(e.target.value)}
          placeholder={
            "Name,Club,Seed\nA5 16 Black,A5,1\nVision 16 Elite,Vision,2"
          }
          className="font-mono text-sm"
        />
        {teamsText.trim() && (
          <p className="hint" aria-live="polite">
            {parsed.rows.length} team{parsed.rows.length === 1 ? "" : "s"}{" "}
            recognized
            {!multi && parsed.rows.length > teamCount
              ? ` (more than ${teamCount}; all will be added)`
              : ""}
            .
            {parsed.errors.length > 0 && (
              <span className="text-azalea">
                {" "}
                {parsed.errors
                  .map((e) => `Line ${e.line}: ${e.message}`)
                  .join(" ")}
              </span>
            )}
          </p>
        )}
      </section>

      <SubmitButton pendingText="Creating…" disabled={!valid}>
        Create tournament
      </SubmitButton>
    </form>
  );
}
