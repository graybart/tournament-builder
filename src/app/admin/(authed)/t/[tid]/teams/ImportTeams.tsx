"use client";
import { useMemo, useState } from "react";
import { parseTeamList } from "@/engine/csv";
import { SubmitButton } from "@/components/SubmitButton";
import { importTeams } from "../actions";

export function ImportTeams({
  tid,
  locked,
  division,
  multi,
}: {
  tid: number;
  locked: boolean;
  division: { id: number; name: string } | null;
  multi: boolean;
}) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"append" | "replace">("append");
  const parsed = useMemo(() => parseTeamList(text), [text]);

  return (
    <form action={importTeams} className="card flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Import teams (CSV paste)</h2>
      <input type="hidden" name="tid" value={tid} />
      {division && <input type="hidden" name="div" value={division.id} />}
      <p className="hint">
        Paste from a spreadsheet or CSV. With a header row, columns can be <code>name</code>, <code>club</code>,{" "}
        <code>seed</code>, <code>pool</code>
        {multi ? (
          <>
            , <code>division</code>
          </>
        ) : null}{" "}
        in any order. Without one, the order is name, club, seed, pool.
        {multi && division && (
          <>
            {" "}
            Rows without a division go to <strong>{division.name}</strong>.
          </>
        )}
      </p>
      <textarea
        name="csv"
        rows={8}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="font-mono text-sm"
        placeholder={"name,club,seed,pool\nA5 16 Black,A5,1,A\nVision 16 Elite,Vision,2,B"}
        aria-describedby="import-preview"
      />
      <fieldset className="flex flex-col gap-1 sm:flex-row sm:gap-6">
        <legend className="sr-only">Import mode</legend>
        <label className="flex min-h-12 items-center gap-3">
          <input type="radio" name="mode" value="append" checked={mode === "append"} onChange={() => setMode("append")} className="size-5" />
          Add to existing teams
        </label>
        <label className="flex min-h-12 items-center gap-3">
          <input type="radio" name="mode" value="replace" checked={mode === "replace"} onChange={() => setMode("replace")} className="size-5" />
          Replace all teams
        </label>
      </fieldset>
      {mode === "replace" && (
        <p className="text-sm font-medium text-azalea">
          Deletes every current team{multi && division ? ` in ${division.name}` : ""}. With no pool column, the new teams are
          snake-distributed into the existing pools by seed.
        </p>
      )}
      <div id="import-preview" aria-live="polite">
        {text.trim() !== "" && (
          <>
            <p className="font-medium">
              {parsed.rows.length} team{parsed.rows.length === 1 ? "" : "s"} recognized
            </p>
            {parsed.rows.length > 0 && (
              <div className="mt-1 max-h-48 overflow-auto rounded-md border border-navy/15">
                <table className="w-full text-sm">
                  <thead className="bg-diploma text-left">
                    <tr>
                      <th className="px-2 py-1">Name</th>
                      <th className="px-2 py-1">Club</th>
                      <th className="px-2 py-1">Seed</th>
                      <th className="px-2 py-1">Pool</th>
                      {multi && <th className="px-2 py-1">Division</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.rows.map((r) => (
                      <tr key={r.line} className="border-t border-navy/10">
                        <td className="px-2 py-1">{r.name}</td>
                        <td className="px-2 py-1">{r.club}</td>
                        <td className="px-2 py-1">{r.seed ?? ""}</td>
                        <td className="px-2 py-1">{r.pool ?? ""}</td>
                        {multi && <td className="px-2 py-1">{r.division ?? division?.name ?? ""}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {parsed.errors.length > 0 && (
              <ul className="mt-2 text-sm text-azalea">
                {parsed.errors.map((e) => (
                  <li key={e.line + e.message}>
                    Line {e.line}: {e.message}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
      {locked && <p className="text-sm font-medium text-azalea">Import is disabled while a pool schedule exists.</p>}
      <SubmitButton
        pendingText="Importing…"
        disabled={locked || parsed.rows.length === 0}
        className={mode === "replace" ? "btn-danger" : "btn-primary"}
        confirm={mode === "replace" ? "Replace ALL teams? This can't be undone." : undefined}
      >
        {mode === "replace" ? (multi && division ? `Replace ${division.name} teams` : "Replace all teams") : "Add teams"}
      </SubmitButton>
    </form>
  );
}
