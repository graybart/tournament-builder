"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { moveMatchAction, resetScheduleAction, undoAction, updateMatchAction, type ActionResult } from "./actions";

export interface BoardMatch {
  id: number;
  number: number;
  courtId: number | null;
  label: string;
  stageType: "pool" | "swiss" | "bracket";
  poolId: number | null;
  teamAId: number | null;
  teamBId: number | null;
  workTeamId: number | null;
  teamA: string;
  teamB: string;
  work: string | null;
  time: string;
  notBeforeInput: string | null;
  status: "scheduled" | "live" | "final";
  pinned: boolean;
  /** Moved off its computed court/position by hand. */
  movedByHand: boolean;
  severity: "error" | "warning" | null;
  problems: string[];
}

interface Props {
  tid: number;
  courts: { id: number; name: string }[];
  matches: BoardMatch[];
  teams: { id: number; name: string }[];
  pools: { id: number; name: string }[];
  /** Latest undoable hand edit, if any. */
  undo: { label: string; actor: string; ago: string } | null;
}

export function ScheduleBoard({ tid, courts, matches, teams, pools, undo }: Props) {
  const [selected, setSelected] = useState<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [filter, setFilter] = useState<number | "all" | "moved">("all");
  const movedCount = matches.filter((m) => m.movedByHand).length;
  const [editing, setEditing] = useState<BoardMatch | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const columns = useMemo(() => {
    const cols = courts.map((c) => ({ id: c.id as number | null, name: c.name, items: matches.filter((m) => m.courtId === c.id) }));
    const loose = matches.filter((m) => m.courtId === null);
    if (loose.length || selected !== null || dragging !== null) cols.push({ id: null, name: "No court", items: loose });
    return cols;
  }, [courts, matches, selected, dragging]);

  const active = dragging ?? selected;
  const activeMatch = matches.find((m) => m.id === active) ?? null;

  const handle = (p: Promise<ActionResult>) =>
    startTransition(async () => {
      const res = await p;
      setMessage(res.ok ? (res.message ? { ok: true, text: res.message } : null) : { ok: false, text: res.message });
    });

  const place = (courtId: number | null, beforeId: number | null) => {
    if (active === null) return;
    const id = active;
    setSelected(null);
    setDragging(null);
    handle(moveMatchAction(tid, id, courtId, beforeId));
  };

  // Escape cancels a pending move.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSelected(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const zone = (courtId: number | null, beforeId: number | null, label: string) =>
    active === null ? null : (
      <DropZone key={`z-${courtId}-${beforeId}`} label={label} onPlace={() => place(courtId, beforeId)} />
    );

  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label="Highlight pool" className="flex flex-wrap gap-2">
        {[
          { id: "all" as const, name: "All" },
          ...pools,
          ...(movedCount ? [{ id: "moved" as const, name: `Moved by hand (${movedCount})` }] : []),
        ].map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={filter === p.id}
            onClick={() => setFilter(p.id)}
            className={"btn-sm btn " + (filter === p.id ? "bg-navy text-white" : "border-2 border-navy/30 bg-white text-navy")}
          >
            {p.name}
          </button>
        ))}
      </div>

      <p className="hint">
        Tap a match, then tap “Place here” where it should go. On a computer you can also drag. Times are estimates from each
        court’s queue.
      </p>

      {(undo || movedCount > 0) && (
        <div className="flex flex-col gap-2 rounded-md border-2 border-bright-blue/40 bg-bright-blue/5 p-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm">
            {movedCount > 0 ? (
              <>
                <strong>
                  {movedCount} match{movedCount === 1 ? "" : "es"} moved by hand
                </strong>{" "}
                (marked ✋). Times and conflicts reflect your changes.
              </>
            ) : (
              "Schedule matches the computed order."
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            {undo && (
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={pending}
                title={`${undo.actor}, ${undo.ago}`}
                onClick={() => handle(undoAction(tid))}
              >
                ↶ Undo: {undo.label}
              </button>
            )}
            {movedCount > 0 && (
              <button
                type="button"
                className="btn-danger btn-sm"
                disabled={pending}
                onClick={() => {
                  if (window.confirm(`Put all ${movedCount} hand-moved matches back where the scheduler placed them? (You can undo this.)`)) {
                    handle(resetScheduleAction(tid));
                  }
                }}
              >
                Reset to computed schedule
              </button>
            )}
          </div>
        </div>
      )}

      {message && (
        <p role={message.ok ? "status" : "alert"} className={"rounded-md border-2 px-3 py-2 font-medium " + (message.ok ? "border-lawn text-lawn" : "border-azalea text-azalea")}>
          {message.text}
        </p>
      )}

      <div className={"-mx-4 overflow-x-auto px-4 pb-24 " + (pending ? "opacity-60" : "")} aria-busy={pending}>
        <div className="flex gap-3">
          {columns.map((col) => (
            <section key={col.id ?? "none"} className="flex w-64 shrink-0 flex-col gap-2" aria-label={col.name}>
              <h3 className="sticky top-0 rounded-md bg-navy px-3 py-2 font-semibold text-white">
                {col.name} <span className="font-normal text-white/70">· {col.items.length}</span>
              </h3>
              {col.items.map((m, i) => {
                const prevId = col.items[i - 1]?.id;
                const isActive = m.id === active;
                const dim = filter === "moved" ? !m.movedByHand : filter !== "all" && m.poolId !== filter;
                return (
                  <div key={m.id} className="flex flex-col gap-2">
                    {!isActive && prevId !== active && zone(col.id, m.id, "Place here")}
                    <article
                      id={`m-${m.id}`}
                      draggable={!pending}
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = "move";
                        setDragging(m.id);
                      }}
                      onDragEnd={() => setDragging(null)}
                      // Dropping onto a card places the dragged match just before it.
                      onDragOver={(e) => dragging !== null && dragging !== m.id && e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (dragging !== null && dragging !== m.id) place(col.id, m.id);
                      }}
                      className={
                        "rounded-md border-2 bg-white p-3 shadow-sm transition " +
                        (isActive
                          ? "border-bright-blue ring-4 ring-bright-blue/30"
                          : m.severity === "error"
                            ? "border-azalea"
                            : m.severity === "warning"
                              ? "border-buzz"
                              : m.movedByHand
                                ? "border-dashed border-bright-blue"
                                : "border-navy/15") +
                        (dim ? " opacity-40" : "")
                      }
                    >
                      <button
                        type="button"
                        className="flex w-full flex-col items-start gap-1 text-left"
                        aria-pressed={isActive}
                        onClick={() => setSelected(isActive ? null : m.id)}
                      >
                        <span className="flex w-full items-baseline justify-between gap-2 text-sm">
                          <span className="font-bold">M{m.number}</span>
                          <span
                            className={
                              "truncate rounded px-1.5 " +
                              (m.stageType === "bracket"
                                ? "bg-lightgold font-semibold text-navy"
                                : m.stageType === "swiss"
                                  ? "bg-campanile/15 font-semibold text-navy"
                                  : "text-navy/70")
                            }
                          >
                            {m.label}
                          </span>
                          <span className="font-semibold">
                            {m.pinned ? "📌 " : ""}
                            {m.time}
                          </span>
                        </span>
                        <span className="font-semibold leading-snug">
                          {m.teamA} <span className="font-normal text-navy/60">vs</span> {m.teamB}
                        </span>
                        <span className="text-sm text-navy/70">Work: {m.work ?? "—"}</span>
                        {m.movedByHand && (
                          <span className="rounded bg-bright-blue px-2 text-xs font-bold text-white">✋ Moved by hand</span>
                        )}
                        {m.status !== "scheduled" && (
                          <span className={"rounded px-2 text-xs font-bold uppercase text-white " + (m.status === "live" ? "bg-azalea" : "bg-lawn")}>
                            {m.status}
                          </span>
                        )}
                        {m.problems.map((p) => (
                          <span key={p} className={"text-sm font-medium " + (m.severity === "error" ? "text-azalea" : "text-darkgold")}>
                            ⚠ {p}
                          </span>
                        ))}
                      </button>
                      <button type="button" className="btn-secondary btn-sm mt-2 w-full" onClick={() => setEditing(m)}>
                        Edit M{m.number}
                      </button>
                    </article>
                  </div>
                );
              })}
              {col.items[col.items.length - 1]?.id !== active && (
                zone(col.id, null, col.items.length ? "Place at end" : "Place here")
              )}
            </section>
          ))}
        </div>
      </div>

      {selected !== null && activeMatch && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t-4 border-bright-blue bg-white px-4 py-3 shadow-2xl" role="status">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">
              Moving M{activeMatch.number}: tap “Place here”.
            </span>
            <div className="flex gap-2">
              <button type="button" className="btn-secondary btn-sm" onClick={() => setEditing(activeMatch)}>
                Edit
              </button>
              <button type="button" className="btn-primary btn-sm" onClick={() => setSelected(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {editing && (
        <EditDialog
          match={editing}
          teams={teams}
          courts={courts}
          onClose={() => setEditing(null)}
          onSave={(edit, courtId) => {
            const m = editing;
            setEditing(null);
            setSelected(null);
            handle(updateMatchAction(tid, m.id, edit, courtId !== m.courtId ? courtId : undefined));
          }}
        />
      )}
    </div>
  );
}

/** A tap/drop target in a court queue. */
function DropZone({ label, onPlace }: { label: string; onPlace: () => void }) {
  const [over, setOver] = useState(false);
  return (
    <button
      type="button"
      onClick={onPlace}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onPlace();
      }}
      className={
        "min-h-12 w-full rounded-md border-2 border-dashed text-sm font-semibold " +
        (over ? "border-bright-blue bg-bright-blue/10 text-bright-blue" : "border-navy/30 text-navy/70")
      }
    >
      {label}
    </button>
  );
}

function EditDialog({
  match,
  teams,
  courts,
  onClose,
  onSave,
}: {
  match: BoardMatch;
  teams: { id: number; name: string }[];
  courts: { id: number; name: string }[];
  onClose: () => void;
  onSave: (
    edit: { teamAId: number | null; teamBId: number | null; workTeamId: number | null; notBefore: string | null },
    courtId: number | null,
  ) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const num = (v: FormDataEntryValue | null) => (v && v !== "" ? Number(v) : null);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="m-auto w-[min(100vw-2rem,28rem)] rounded-lg p-0 backdrop:bg-navy/60"
      aria-labelledby="edit-title"
    >
      <form
        className="flex flex-col gap-4 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          onSave(
            {
              teamAId: num(fd.get("teamA")),
              teamBId: num(fd.get("teamB")),
              workTeamId: num(fd.get("work")),
              notBefore: (fd.get("notBefore") as string) || null,
            },
            num(fd.get("court")),
          );
        }}
      >
        <h2 id="edit-title" className="text-lg font-bold">
          Edit M{match.number} <span className="font-normal text-navy/70">· {match.label}</span>
        </h2>
        {(["teamA", "teamB"] as const).map((k, i) => (
          <div className="field" key={k}>
            <label htmlFor={`edit-${k}`}>Team {i === 0 ? "A" : "B"}</label>
            <select id={`edit-${k}`} name={k} defaultValue={(i === 0 ? match.teamAId : match.teamBId) ?? ""}>
              <option value="">TBD</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        ))}
        <div className="field">
          <label htmlFor="edit-work">Work team</label>
          <select id="edit-work" name="work" defaultValue={match.workTeamId ?? ""}>
            <option value="">None</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="edit-court">Court</label>
          <select id="edit-court" name="court" defaultValue={match.courtId ?? ""}>
            {courts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="">No court</option>
          </select>
          <span className="hint">Changing court puts the match at the end of that court’s queue.</span>
        </div>
        <div className="field">
          <label htmlFor="edit-notBefore">Don’t start before (optional)</label>
          <input id="edit-notBefore" name="notBefore" type="datetime-local" defaultValue={match.notBeforeInput ?? ""} />
          <span className="hint">Pins the earliest start; later matches on the court shift with it. Clear it to unpin.</span>
        </div>
        <div className="flex gap-2">
          <button type="submit" className="btn-primary flex-1">
            Save
          </button>
          <button type="button" className="btn-secondary" onClick={() => ref.current?.close()}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}
