"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock, Loader2, Minus, Plus } from "lucide-react";
import { matchResult, validateSets } from "@/engine/score";
import type { MatchFormat, SetScore } from "@/engine/types";
import { describeFormat, startText } from "@/lib/formats";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { submitLinkScoreAction, submitScoreAction, type SubmitResult } from "@/app/report/actions";

type Target = { kind: "session"; slug: string; matchId: number } | { kind: "link"; token: string; password?: boolean };

const NAME_KEY = "reporter-name";

/**
 * Phone-friendly final-score entry: one row per set, both teams' points. Shows the same checks the
 * admin score dialog does, then sends the score (it counts right away or waits for an admin).
 */
export function ScoreEntryForm({
  target,
  number,
  teamA,
  teamB,
  format,
  approval,
  reporterName,
  alreadyReported,
}: {
  target: Target;
  number: number;
  teamA: string;
  teamB: string;
  format: MatchFormat;
  approval: boolean;
  /** Shown as "Reporting as …"; for links the reporter types their name. */
  reporterName?: string;
  /** Someone already sent a score that's waiting for approval. */
  alreadyReported?: boolean;
}) {
  const initialSets = format.mode === "best_of" ? Math.ceil(format.sets / 2) : format.sets;
  const [rows, setRows] = useState<{ a: string; b: string }[]>(() => Array.from({ length: initialSets }, () => ({ a: "", b: "" })));
  const [name, setName] = useState("");
  const [qrPassword, setQrPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [confirmWarnings, setConfirmWarnings] = useState(false);

  useEffect(() => {
    if (target.kind !== "link") return;
    try {
      setName(localStorage.getItem(NAME_KEY) ?? "");
    } catch {}
  }, [target.kind]);

  const sets: SetScore[] = rows.filter((r) => r.a !== "" || r.b !== "").map((r) => ({ a: Number(r.a) || 0, b: Number(r.b) || 0 }));
  const { errors, warnings } = validateSets(sets, format);
  const res = sets.length ? matchResult(sets, format) : null;
  const unfinished = format.mode === "best_of" && sets.length > 0 && !res?.winner ? ["The match isn’t decided yet: add the deciding set."] : [];
  const allErrors = [...errors, ...unfinished];
  const winner = res?.winner === "A" ? teamA : res?.winner === "B" ? teamB : null;
  const setsWon = (s: "a" | "b") => sets.filter((x) => (s === "a" ? x.a > x.b : x.b > x.a)).length;

  const set = (i: number, side: "a" | "b", v: string) => {
    setConfirmWarnings(false);
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [side]: v.replace(/\D/g, "").slice(0, 2) } : r)));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!sets.length || allErrors.length) return;
    if (warnings.length && !confirmWarnings) {
      setConfirmWarnings(true);
      return;
    }
    setPending(true);
    try {
      if (target.kind === "link") {
        try {
          localStorage.setItem(NAME_KEY, name.trim());
        } catch {}
        setResult(await submitLinkScoreAction(target.token, name, sets, qrPassword));
      } else setResult(await submitScoreAction(target.slug, target.matchId, sets));
    } catch {
      setResult({ ok: false, message: "Couldn’t send the score. Check your connection and try again." });
    } finally {
      setPending(false);
    }
  }

  if (result?.ok) {
    const done = result.outcome.status === "applied";
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border bg-card p-6 text-center shadow-xs">
        {done ? <CheckCircle2 className="size-10 text-success" /> : <Clock className="size-10 text-live" />}
        <p className="text-lg font-bold">{done ? `M${number} is final.` : `Sent for approval.`}</p>
        <p className="text-sm text-muted-foreground">
          {done ? "The score is posted." : "It posts once an admin approves it."}
        </p>
        <p className="font-semibold tabular-nums">{sets.map((s) => `${s.a}–${s.b}`).join(", ")}</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {alreadyReported && (
        <Alert>
          <AlertDescription>A score for this match is already waiting for approval.</AlertDescription>
        </Alert>
      )}
      <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <div className="grid grid-cols-[3.5rem_1fr_1fr] items-end gap-2 border-b bg-muted/60 px-3 py-2 text-sm font-semibold">
          <span className="text-xs text-muted-foreground uppercase">Set</span>
          <span className="truncate" title={teamA}>
            {teamA}
          </span>
          <span className="truncate" title={teamB}>
            {teamB}
          </span>
        </div>
        <ol className="divide-y">
          {rows.map((r, i) => (
            <li key={i} className="grid grid-cols-[3.5rem_1fr_1fr] items-center gap-2 px-3 py-2">
              <span className="font-bold text-muted-foreground">S{i + 1}</span>
              {(["a", "b"] as const).map((side) => (
                <Input
                  key={side}
                  aria-label={`Set ${i + 1}, ${side === "a" ? teamA : teamB}`}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  value={r[side]}
                  onChange={(e) => set(i, side, e.target.value)}
                  className="h-12 text-center text-xl font-bold tabular-nums"
                />
              ))}
            </li>
          ))}
        </ol>
        <div className="flex items-center justify-between gap-2 border-t px-3 py-2 text-sm">
          <span className="text-muted-foreground">{describeFormat(format)}</span>
          <span className="flex gap-1">
            {rows.length > 1 && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setRows((rs) => rs.slice(0, -1))}>
                <Minus /> Set
              </Button>
            )}
            {rows.length < format.sets && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setRows((rs) => [...rs, { a: "", b: "" }])}>
                <Plus /> Set
              </Button>
            )}
          </span>
        </div>
      </div>

      {!!format.startAt && (
        <p className="-mt-2 text-sm text-muted-foreground">
          Enter the scoreboard totals, including the {startText(format)!.replace(/^start /, "")} start.
        </p>
      )}

      {sets.length > 0 && !allErrors.length && (
        <p className="text-center text-sm">
          {winner ? (
            <>
              <strong>{winner}</strong> wins, {Math.max(setsWon("a"), setsWon("b"))}–{Math.min(setsWon("a"), setsWon("b"))}
            </>
          ) : (
            <>
              Split {setsWon("a")}–{setsWon("b")}
            </>
          )}
        </p>
      )}

      {allErrors.length > 0 && sets.length > 0 && (
        <Alert variant="destructive">
          <AlertDescription>{allErrors.join(" ")}</AlertDescription>
        </Alert>
      )}
      {warnings.length > 0 && !allErrors.length && (
        <Alert className={cn("border-warning/50", confirmWarnings && "bg-warning/10")}>
          <AlertDescription>
            {warnings.join(" ")}
            {confirmWarnings && <strong className="mt-1 block">Double-check the score, then tap Send again.</strong>}
          </AlertDescription>
        </Alert>
      )}

      {target.kind === "link" ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="reporter-name">Your name</Label>
          <Input id="reporter-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={60} required minLength={2} />
          {target.password && (
            <>
              <Label htmlFor="qr-password" className="mt-2">
                Password
              </Label>
              <Input id="qr-password" type="password" value={qrPassword} onChange={(e) => setQrPassword(e.target.value)} autoComplete="off" required />
            </>
          )}
        </div>
      ) : (
        reporterName && <p className="text-sm text-muted-foreground">Reporting as {reporterName}.</p>
      )}

      {result && !result.ok && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{result.message}</AlertDescription>
        </Alert>
      )}

      <Button type="submit" size="lg" disabled={pending || !sets.length || allErrors.length > 0 || (target.kind === "link" && (name.trim().length < 2 || (!!target.password && !qrPassword)))}>
        {pending ? <Loader2 className="animate-spin" /> : null}
        {approval ? "Send for approval" : "Send final score"}
      </Button>
    </form>
  );
}
