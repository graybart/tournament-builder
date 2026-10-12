"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { matchResult, setTarget, validateSets } from "@/engine/score";
import type { MatchFormat, SetScore } from "@/engine/types";
import { saveScoreAction, type SaveResult } from "../actions";

type Status = "scheduled" | "live" | "final";

interface Props {
  tid: number;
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
}

type Row = { a: string; b: string };

export function ScoreForm({ tid, match, format }: Props) {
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
      }
    });
  };

  const clearAll = () => {
    if (!window.confirm("Clear every score on this match and set it back to scheduled?")) return;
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

  const statusPill = (s: Status) =>
    s === "live" ? "bg-azalea text-white" : s === "final" ? "bg-lawn text-white" : "bg-navy/10 text-navy";

  return (
    <div className="flex flex-col gap-4">
      <div className="card flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="font-bold">
            M{match.number} · {match.court}
          </span>
          <span className={"rounded-full px-3 py-0.5 text-xs font-bold uppercase " + statusPill(status)}>{status}</span>
        </div>
        <div className="text-sm text-navy/70">
          {match.label} · {match.time}
          {match.work ? ` · Work: ${match.work}` : ""}
        </div>
        <div className="text-sm text-navy/70">
          {format.mode === "fixed_sets" ? `${format.sets} sets` : `Best of ${format.sets}`} to {format.targets.join("/")}, win by{" "}
          {format.winBy}
        </div>
      </div>

      <form
        className="card flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit("final");
        }}
      >
        <div className="grid grid-cols-[1fr_5rem_5rem] items-end gap-x-3 gap-y-3">
          <span />
          <span className="text-center text-sm font-bold leading-tight" id="teamA-h">
            {match.teamA}
          </span>
          <span className="text-center text-sm font-bold leading-tight" id="teamB-h">
            {match.teamB}
          </span>
          {rows.map((row, i) => (
            <div key={i} className="contents">
              <label className="text-sm font-semibold" htmlFor={`s${i}a`}>
                Set {i + 1}
                <span className="block font-normal text-navy/60">
                  to {setTarget(format, i)}
                  {format.mode === "best_of" && i >= Math.floor(format.sets / 2) + 1 ? " (if needed)" : ""}
                </span>
              </label>
              {(["a", "b"] as const).map((side) => (
                <input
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
                  className="!min-h-16 text-center text-3xl font-bold tabular-nums"
                />
              ))}
            </div>
          ))}
        </div>

        <p className="text-lg font-semibold" aria-live="polite">
          {summary}
        </p>

        {parsed.errors.length > 0 && (
          <ul className="text-sm font-medium text-azalea" aria-live="polite">
            {parsed.errors.map((e) => (
              <li key={e}>✖ {e}</li>
            ))}
          </ul>
        )}
        {parsed.warnings.length > 0 && (
          <ul className="text-sm font-medium text-darkgold" aria-live="polite">
            {parsed.warnings.map((w) => (
              <li key={w}>⚠ {w}</li>
            ))}
          </ul>
        )}

        {wasFinal && (
          <div className="field">
            <label htmlFor="reason">Reason for correction (optional, goes in the log)</label>
            <input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. scorekeeper swapped teams" />
          </div>
        )}

        {pendingWarn ? (
          <div className="flex flex-col gap-2 rounded-md border-2 border-buzz bg-buzz/10 p-3">
            <p className="font-semibold">These scores look unusual (see ⚠ above). Save anyway?</p>
            <div className="flex gap-2">
              <button type="button" className="btn-primary flex-1" disabled={pending} onClick={() => submit(pendingWarn, true)}>
                Save anyway
              </button>
              <button type="button" className="btn-secondary" onClick={() => setPendingWarn(null)}>
                Fix scores
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <button type="submit" className="btn-primary !min-h-14 text-lg" disabled={pending || parsed.errors.length > 0 || parsed.sets.length === 0}>
              {pending ? "Saving…" : status === "final" ? "Save correction (final)" : "Save as final"}
            </button>
            <div className="flex gap-2">
              {status !== "final" ? (
                <button
                  type="button"
                  className="btn-secondary flex-1"
                  disabled={pending || parsed.errors.length > 0}
                  onClick={() => submit("live")}
                >
                  {status === "scheduled" && parsed.sets.length === 0 ? "Start match (live)" : "Save, still live"}
                </button>
              ) : (
                <button type="button" className="btn-secondary flex-1" disabled={pending} onClick={() => submit("live", true)}>
                  Reopen (back to live)
                </button>
              )}
              {(status !== "scheduled" || parsed.sets.length > 0) && (
                <button type="button" className="btn-danger" disabled={pending} onClick={clearAll}>
                  Clear
                </button>
              )}
            </div>
          </div>
        )}
      </form>

      {result && <ResultBanner tid={tid} result={result} onOverwrite={(v) => setVersion(v)} />}

      <Link href={`/admin/t/${tid}/scores`} className="btn-secondary">
        ← All matches
      </Link>
    </div>
  );
}

function ResultBanner({ tid, result, onOverwrite }: { tid: number; result: SaveResult; onOverwrite: (version: number) => void }) {
  if (result.ok) {
    return (
      <div role="status" className="flex flex-col gap-2 rounded-md border-2 border-lawn bg-lawn/5 p-3 font-medium text-lawn">
        <span>{result.changed ? `Saved — ${result.status}.` : "No changes to save."}</span>
        {result.next && (
          <Link href={`/admin/t/${tid}/scores/${result.next.id}`} className="btn-primary">
            Next on this court: M{result.next.number} →
          </Link>
        )}
      </div>
    );
  }
  if (result.conflict) {
    const c = result.conflict;
    const when = c.at ? new Date(c.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
    return (
      <div role="alert" className="flex flex-col gap-2 rounded-md border-2 border-azalea bg-azalea/5 p-3">
        <p className="font-semibold text-azalea">Not saved: {c.by ?? "another organizer"} saved this match first{when ? ` at ${when}` : ""}.</p>
        <p>
          Their entry: <strong>{c.sets.length ? c.sets.map((s) => `${s.a}–${s.b}`).join(", ") : "no scores"}</strong> ({c.status})
        </p>
        <div className="flex gap-2">
          <button type="button" className="btn-primary flex-1" onClick={() => window.location.reload()}>
            Use theirs
          </button>
          <button type="button" className="btn-secondary" onClick={() => onOverwrite(c.version)}>
            Keep mine (then save again)
          </button>
        </div>
      </div>
    );
  }
  return (
    <p role="alert" className="rounded-md border-2 border-azalea bg-azalea/5 p-3 font-medium text-azalea">
      {result.message}
    </p>
  );
}
