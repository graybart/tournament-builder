"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

export interface ListMatch {
  id: number;
  number: number;
  courtId: number | null;
  court: string;
  label: string;
  time: string;
  teamA: string;
  teamB: string;
  status: "scheduled" | "live" | "final";
  score: string;
  needsReview: boolean;
}

const KEY = "tb-scores-court";

export function ScoresList({ tid, courts, matches }: { tid: number; courts: { id: number; name: string }[]; matches: ListMatch[] }) {
  const [court, setCourt] = useState<number | "all">("all");
  const [q, setQ] = useState("");
  const [showDone, setShowDone] = useState(false);

  // Remember the organizer's court on this device.
  useEffect(() => {
    try {
      const v = localStorage.getItem(KEY);
      if (v) setCourt(v === "all" ? "all" : Number(v));
    } catch {}
  }, []);
  const pickCourt = (c: number | "all") => {
    setCourt(c);
    try {
      localStorage.setItem(KEY, String(c));
    } catch {}
  };

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return matches.filter(
      (m) =>
        (court === "all" || m.courtId === court) &&
        (!needle ||
          m.teamA.toLowerCase().includes(needle) ||
          m.teamB.toLowerCase().includes(needle) ||
          `m${m.number}` === needle ||
          String(m.number) === needle),
    );
  }, [matches, court, q]);

  const open = filtered.filter((m) => m.status !== "final");
  const done = filtered.filter((m) => m.status === "final");

  const Row = ({ m }: { m: ListMatch }) => (
    <li>
      <Link
        href={`/admin/t/${tid}/scores/${m.id}`}
        className={
          "flex min-h-16 flex-col gap-1 rounded-md border-2 bg-white px-3 py-2 " +
          (m.status === "live" ? "border-azalea" : m.needsReview ? "border-buzz" : "border-navy/15")
        }
      >
        <span className="flex items-baseline justify-between gap-2 text-sm">
          <span className="font-bold">M{m.number}</span>
          <span className="truncate text-navy/70">
            {m.court} · {m.label}
          </span>
          <span className="font-semibold">{m.time}</span>
        </span>
        <span className="font-semibold leading-snug">
          {m.teamA} <span className="font-normal text-navy/60">vs</span> {m.teamB}
        </span>
        <span className="flex items-center gap-2 text-sm">
          {m.status === "live" && <span className="rounded bg-azalea px-2 text-xs font-bold uppercase text-white">Live</span>}
          {m.status === "final" && <span className="rounded bg-lawn px-2 text-xs font-bold uppercase text-white">Final</span>}
          {m.needsReview && <span className="rounded bg-buzz px-2 text-xs font-bold uppercase text-navy">Check</span>}
          <span className="tabular-nums">{m.score}</span>
        </span>
      </Link>
    </li>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="field">
        <label htmlFor="search">Find a match</label>
        <input id="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Team name or match number" />
      </div>
      <div role="group" aria-label="Court" className="flex flex-wrap gap-2">
        {[{ id: "all" as const, name: "All courts" }, ...courts].map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={court === c.id}
            onClick={() => pickCourt(c.id)}
            className={"btn btn-sm " + (court === c.id ? "bg-navy text-white" : "border-2 border-navy/30 bg-white")}
          >
            {c.name}
          </button>
        ))}
      </div>

      <section aria-labelledby="open-h" className="flex flex-col gap-2">
        <h2 id="open-h" className="font-semibold">
          To play ({open.length})
        </h2>
        {open.length === 0 ? <p className="hint">Nothing left here.</p> : <ul className="flex flex-col gap-2">{open.map((m) => <Row key={m.id} m={m} />)}</ul>}
      </section>

      <section aria-labelledby="done-h" className="flex flex-col gap-2">
        <button type="button" className="btn-secondary" aria-expanded={showDone} onClick={() => setShowDone(!showDone)} id="done-h">
          {showDone ? "Hide" : "Show"} completed ({done.length})
        </button>
        {showDone && <ul className="flex flex-col gap-2">{done.map((m) => <Row key={m.id} m={m} />)}</ul>}
      </section>
    </div>
  );
}
