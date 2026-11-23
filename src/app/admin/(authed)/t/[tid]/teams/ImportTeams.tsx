"use client";
import { useMemo, useState } from "react";
import { parseTeamList } from "@/engine/csv";
import { SubmitButton } from "@/components/SubmitButton";
import { importTeams } from "../actions";
import { TriangleAlert } from "lucide-react";
import { Section } from "@/components/admin/bits";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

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
    <form action={importTeams}>
      <Section
        title="Import teams"
        description={
          <>
            Paste from a spreadsheet or CSV. With a header row, columns can be <code>name</code>, <code>club</code>, <code>seed</code>, <code>pool</code>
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
          </>
        }
      >
        <input type="hidden" name="tid" value={tid} />
        {division && <input type="hidden" name="div" value={division.id} />}
        <Textarea
          name="csv"
          rows={8}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="min-h-40 font-mono text-sm"
          placeholder={"name,club,seed,pool\nA5 16 Black,A5,1,A\nVision 16 Elite,Vision,2,B"}
          aria-label="Teams to import"
          aria-describedby="import-preview"
        />
        <RadioGroup name="mode" value={mode} onValueChange={(v) => setMode(v as "append" | "replace")} className="grid-cols-1 gap-2 sm:grid-cols-2" aria-label="Import mode">
          {(
            [
              ["append", "Add to existing teams"],
              ["replace", "Replace all teams"],
            ] as const
          ).map(([v, l]) => (
            <Label key={v} htmlFor={`imp-${v}`} className="flex min-h-11 items-center gap-3 rounded-lg border px-3 font-medium has-[[data-state=checked]]:border-primary/50 has-[[data-state=checked]]:bg-accent">
              <RadioGroupItem id={`imp-${v}`} value={v} />
              {l}
            </Label>
          ))}
        </RadioGroup>
        {mode === "replace" && (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertDescription>
              Deletes every current team{multi && division ? ` in ${division.name}` : ""}. With no pool column, the new teams are snake-distributed into the existing pools by seed.
            </AlertDescription>
          </Alert>
        )}
        <div id="import-preview" aria-live="polite" className="flex flex-col gap-2">
          {text.trim() !== "" && (
            <>
              <p className="text-sm font-semibold">
                {parsed.rows.length} team{parsed.rows.length === 1 ? "" : "s"} recognized
              </p>
              {parsed.rows.length > 0 && (
                <div className="max-h-56 overflow-auto rounded-lg border">
                  <Table>
                    <TableHeader className="sticky top-0 bg-muted">
                      <TableRow>
                        <TableHead>Name</TableHead>
                        <TableHead>Club</TableHead>
                        <TableHead>Seed</TableHead>
                        <TableHead>Pool</TableHead>
                        {multi && <TableHead>Division</TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {parsed.rows.map((r) => (
                        <TableRow key={r.line}>
                          <TableCell>{r.name}</TableCell>
                          <TableCell>{r.club}</TableCell>
                          <TableCell>{r.seed ?? ""}</TableCell>
                          <TableCell>{r.pool ?? ""}</TableCell>
                          {multi && <TableCell>{r.division ?? division?.name ?? ""}</TableCell>}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              {parsed.errors.length > 0 && (
                <ul className="text-sm text-destructive">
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
        {locked && <p className="text-sm font-medium text-destructive">Import is disabled while a pool schedule exists.</p>}
        <SubmitButton
          pendingText="Importing…"
          disabled={locked || parsed.rows.length === 0}
          variant={mode === "replace" ? "destructive" : "default"}
          className="self-start"
          confirm={mode === "replace" ? "Replace ALL teams? This can’t be undone." : undefined}
        >
          {mode === "replace" ? (multi && division ? `Replace ${division.name} teams` : "Replace all teams") : "Add teams"}
        </SubmitButton>
      </Section>
    </form>
  );
}
