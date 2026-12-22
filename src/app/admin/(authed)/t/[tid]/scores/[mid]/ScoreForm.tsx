"use client";

import { describeFormat, startText } from "@/lib/formats";
import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { ArrowRight, CircleCheck, CircleX, Loader2, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { BoardSuggestion } from "./BoardSuggestion";
import { matchResult, setTarget, validateSets } from "@/engine/score";
import type { MatchFormat, SetScore } from "@/engine/types";
import { saveScoreAction, type SaveResult } from "../actions";

type Status = "scheduled" | "live" | "final";

interface Props {
  tid: number;
  slug: string;
  courtId: number | null;
  /** Live scoreboards are on for this tournament (otherwise there's no scoreboard section). */
  liveScoreboards: boolean;
  match: {
    id: number;
    number: number;
    version: number;
    status: Status;
    sets: SetScore[];
    teamA: string;
    teamB: string;
    work: string | null;
    court: string;
    label: string;
    time: string;
  };
  format: MatchFormat;
  /** In the score dialog: open another match there instead of navigating. */
  onOpenMatch?: (id: number) => void;
  /** Called after any successful save. */
  onSaved?: () => void;
}

type Row = { a: string; b: string };

export function ScoreForm({ tid, slug, courtId, liveScoreboards, match, format, onOpenMatch, onSaved }: Props) {
  const rowCount = format.sets;
  const [rows, setRows] = useState<Row[]>(() =>
    Array.from({ length: rowCount }, (_, i) => ({
      a: match.sets[i] ? String(match.sets[i]!.a) : "",
      b: match.sets[i] ? String(match.sets[i]!.b) : "",
    })),
  );
  const [version, setVersion] = useState(match.version);
  const [status, setStatus] = useState<Status>(match.status);
  const [reason, setReason] = useState("");
  const [pendingWarn, setPendingWarn] = useState<Status | null>(null);
  const [result, setResult] = useState<SaveResult | null>(null);
  const [pending, start] = useTransition();
  const inputs = useRef<(HTMLInputElement | null)[]>([]);

  const parsed = useMemo(() => {
    const sets: SetScore[] = [];
    const missing: string[] = [];
    rows.forEach((r, i) => {
      const hasA = r.a.trim() !== "";
      const hasB = r.b.trim() !== "";
      if (hasA && hasB) sets.push({ a: Number(r.a), b: Number(r.b) });
      else if (hasA || hasB) missing.push(`Set ${i + 1} is missing a score.`);
    });
    // A gap (set 1 blank, set 2 filled) is a mistake.
    const lastFilled = rows.findLastIndex((r) => r.a.trim() !== "" || r.b.trim() !== "");
    const gap = lastFilled > 0 && rows.slice(0, lastFilled).some((r) => r.a.trim() === "" && r.b.trim() === "");
    if (gap) missing.push("Fill in sets in order.");
    const v = validateSets(sets, format);
    return { sets, errors: [...missing, ...v.errors], warnings: v.warnings, result: matchResult(sets, format) };
  }, [rows, format]);

  const wasFinal = match.status === "final" || status === "final";

  const submit = (target: Status, force = false) => {
    if (parsed.errors.length && target !== "scheduled") return;
    if (!force && parsed.warnings.length && target !== "scheduled") {
      setPendingWarn(target);
      return;
    }
    setPendingWarn(null);
    const sets = target === "scheduled" && !parsed.sets.length ? [] : parsed.sets;
    start(async () => {
      const res = await saveScoreAction(tid, match.id, { sets, status: target, expectedVersion: version, reason });
      setResult(res);
      if (res.ok) {
        setVersion(res.version);
        setStatus(res.status);
        setReason("");
        onSaved?.();
      }
    });
  };

  const clearAll = () => {
    setRows(rows.map(() => ({ a: "", b: "" })));
    start(async () => {
      const res = await saveScoreAction(tid, match.id, { sets: [], status: "scheduled", expectedVersion: version, reason });
      setResult(res);
      if (res.ok) {
        setVersion(res.version);
        setStatus(res.status);
      }
    });
  };

  const onChange = (i: number, side: "a" | "b", raw: string) => {
    const val = raw.replace(/\D/g, "").slice(0, 2);
    setRows((prev) => prev.map((r, k) => (k === i ? { ...r, [side]: val } : r)));
    setPendingWarn(null);
    // Two digits typed → jump to the next box.
    if (val.length === 2) inputs.current[i * 2 + (side === "a" ? 1 : 2)]?.focus();
  };

  const r = parsed.result;
  const summary =
    parsed.sets.length === 0
      ? "No sets entered yet."
      : r.winner
        ? `${r.winner === "A" ? match.teamA : match.teamB} ${r.complete ? "wins" : "leads"} ${Math.max(r.setsA, r.setsB)}–${Math.min(r.setsA, r.setsB)}`
        : r.complete
          ? `Split ${r.setsA}–${r.setsB} (points ${r.pointsA}–${r.pointsB})`
          : `Sets ${r.setsA}–${r.setsB}`;

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-1 px-4">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold">
            M{match.number} · {match.court}
          </span>
          <Badge variant={status === "live" ? "live" : status === "final" ? "success" : "secondary"}>{status.toUpperCase()}</Badge>
        </div>
        <div className="text-sm text-muted-foreground">
          {match.label} · {match.time}
          {match.work ? ` · Work: ${match.work}` : ""}
        </div>
        <div className="text-sm text-muted-foreground">
          {describeFormat(format)}, win by {format.winBy}
          {format.startAt ? ` · enter totals, including the ${startText(format)!.replace(/^start /, "")} start` : ""}
        </div>
      </Card>

      {liveScoreboards && (
      <BoardSuggestion
        slug={slug}
        courtId={courtId}
        matchId={match.id}
        teamA={match.teamA}
        teamB={match.teamB}
        maxSets={rowCount}
        onUse={(sets) => {
          setRows(Array.from({ length: rowCount }, (_, i) => ({ a: sets[i] ? String(sets[i]!.a) : "", b: sets[i] ? String(sets[i]!.b) : "" })));
          setPendingWarn(null);
        }}
      />
      )}

      <Card>
        <CardContent>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit("final");
            }}
          >
            <div className="grid grid-cols-[1fr_5.5rem_5.5rem] items-end gap-x-3 gap-y-3">
              <span />
              <span className="text-center text-sm leading-tight font-bold" id="teamA-h">
                {match.teamA}
              </span>
              <span className="text-center text-sm leading-tight font-bold" id="teamB-h">
                {match.teamB}
              </span>
              {rows.map((row, i) => (
                <div key={i} className="contents">
                  <label className="text-sm font-semibold" htmlFor={`s${i}a`}>
                    Set {i + 1}
                    <span className="block font-normal text-muted-foreground">
                      to {setTarget(format, i)}
                      {format.mode === "best_of" && i >= Math.floor(format.sets / 2) + 1 ? " (if needed)" : ""}
                    </span>
                  </label>
                  {(["a", "b"] as const).map((side) => (
                    <Input
                      key={side}
                      id={`s${i}${side}`}
                      ref={(el) => {
                        inputs.current[i * 2 + (side === "a" ? 0 : 1)] = el;
                      }}
                      aria-label={`Set ${i + 1}, ${side === "a" ? match.teamA : match.teamB}`}
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete="off"
                      value={row[side]}
                      onChange={(e) => onChange(i, side, e.target.value)}
                      onFocus={(e) => e.target.select()}
                      className="h-16 text-center text-3xl font-bold tabular-nums md:text-3xl"
                    />
                  ))}
                </div>
              ))}
            </div>

            <p className="text-lg font-semibold" aria-live="polite">
              {summary}
            </p>

            {parsed.errors.length > 0 && (
              <ul className="flex flex-col gap-1 text-sm font-medium text-destructive" aria-live="polite">
                {parsed.errors.map((e) => (
                  <li key={e} className="flex items-start gap-1.5">
                    <CircleX className="mt-0.5 size-4 shrink-0" /> {e}
                  </li>
                ))}
              </ul>
            )}
            {parsed.warnings.length > 0 && (
              <ul className="flex flex-col gap-1 text-sm font-medium text-gold-ink" aria-live="polite">
                {parsed.warnings.map((w) => (
                  <li key={w} className="flex items-start gap-1.5">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0" /> {w}
                  </li>
                ))}
              </ul>
            )}

            {wasFinal && (
              <Field className="gap-1.5">
                <FieldLabel htmlFor="reason">Reason for correction (optional, goes in the log)</FieldLabel>
                <Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. scorekeeper swapped teams" />
              </Field>
            )}

            {pendingWarn ? (
              <Alert variant="warning">
                <TriangleAlert />
                <AlertTitle>These scores look unusual. Save anyway?</AlertTitle>
                <AlertDescription className="mt-2 flex w-full gap-2">
                  <Button type="button" className="flex-1" disabled={pending} onClick={() => submit(pendingWarn, true)}>
                    Save anyway
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setPendingWarn(null)}>
                    Fix scores
                  </Button>
                </AlertDescription>
              </Alert>
            ) : (
              <div className="flex flex-col gap-2">
                <Button type="submit" size="lg" className="h-14 text-lg" disabled={pending || parsed.errors.length > 0 || parsed.sets.length === 0}>
                  {pending ? (
                    <>
                      <Loader2 className="animate-spin" /> Saving…
                    </>
                  ) : status === "final" ? (
                    "Save correction (final)"
                  ) : (
                    "Save as final"
                  )}
                </Button>
                <div className="flex gap-2">
                  {status !== "final" ? (
                    <Button type="button" variant="outline" className="flex-1" disabled={pending || parsed.errors.length > 0} onClick={() => submit("live")}>
                      {status === "scheduled" && parsed.sets.length === 0 ? "Start match (live)" : "Save, still live"}
                    </Button>
                  ) : (
                    <Button type="button" variant="outline" className="flex-1" disabled={pending} onClick={() => submit("live", true)}>
                      Reopen (back to live)
                    </Button>
                  )}
                  {(status !== "scheduled" || parsed.sets.length > 0) && (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button type="button" variant="outline-destructive" disabled={pending}>
                          Clear
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Clear this match?</AlertDialogTitle>
                          <AlertDialogDescription>Removes every score on M{match.number} and sets it back to scheduled. The log keeps a record.</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction variant="destructive" onClick={clearAll}>
                            Clear scores
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </div>
              </div>
            )}
          </form>
        </CardContent>
      </Card>

      {result && <ResultBanner tid={tid} result={result} onOverwrite={(v) => setVersion(v)} onOpenMatch={onOpenMatch} />}
    </div>
  );
}

function ResultBanner({
  tid,
  result,
  onOverwrite,
  onOpenMatch,
}: {
  tid: number;
  result: SaveResult;
  onOverwrite: (version: number) => void;
  onOpenMatch?: (id: number) => void;
}) {
  if (result.ok) {
    return (
      <Alert variant="success" role="status">
        <CircleCheck />
        <AlertTitle>{result.changed ? `Saved — ${result.status}.` : "No changes to save."}</AlertTitle>
        {result.next && (
          <AlertDescription className="mt-2 w-full">
            {onOpenMatch ? (
              <Button type="button" className="w-full" onClick={() => onOpenMatch(result.next!.id)}>
                Next on this court: M{result.next.number} <ArrowRight />
              </Button>
            ) : (
              <Button asChild className="w-full">
                <Link href={`/admin/t/${tid}/scores/${result.next.id}`}>
                  Next on this court: M{result.next.number} <ArrowRight />
                </Link>
              </Button>
            )}
          </AlertDescription>
        )}
      </Alert>
    );
  }
  if (result.conflict) {
    const c = result.conflict;
    const when = c.at ? new Date(c.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
    return (
      <Alert variant="destructive">
        <CircleX />
        <AlertTitle>
          Not saved: {c.by ?? "another organizer"} saved this match first{when ? ` at ${when}` : ""}.
        </AlertTitle>
        <AlertDescription className="w-full text-foreground">
          <p>
            Their entry: <strong>{c.sets.length ? c.sets.map((s) => `${s.a}–${s.b}`).join(", ") : "no scores"}</strong> ({c.status})
          </p>
          <div className={cn("mt-2 flex w-full gap-2")}>
            <Button className="flex-1" onClick={() => window.location.reload()}>
              Use theirs
            </Button>
            <Button variant="outline" onClick={() => onOverwrite(c.version)}>
              Keep mine (then save again)
            </Button>
          </div>
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <Alert variant="destructive">
      <CircleX />
      <AlertTitle>{result.message}</AlertTitle>
    </Alert>
  );
}
