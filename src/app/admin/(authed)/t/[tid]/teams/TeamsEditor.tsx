"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, GripVertical, ListOrdered, Loader2, Plus, Save, Trash2, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { clubMismatches } from "@/lib/clubCheck";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { saveTeamsAction, type TeamEdit } from "../actions";

interface Row extends TeamEdit {
  poolName: string | null;
  locked: boolean;
  deleted?: boolean;
}

/**
 * Every team on one form. Edits, new rows and deletions stay on the page until Save all.
 * Rows can be dragged (or moved with the arrows) and then numbered with Seed in order.
 */
export function TeamsEditor({
  tid,
  title,
  initial,
  divisions,
  defaultDivisionId,
}: {
  tid: number;
  title: React.ReactNode;
  initial: Row[];
  divisions: { id: number; code: string }[] | null;
  defaultDivisionId: number;
}) {
  const router = useRouter();
  const [rows, setRows] = useState(initial);
  const [pending, start] = useTransition();
  const nextId = useRef(-1);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  // Take fresh server data after a save.
  const key = JSON.stringify(initial);
  useEffect(() => setRows(initial), [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = useMemo(() => JSON.stringify(rows) !== key, [rows, key]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const live = rows.filter((r) => !r.deleted);
  const seeds = live.map((r) => r.seed).filter((s): s is number => !!s);
  const dupes = new Set(seeds.filter((s, i) => seeds.indexOf(s) !== i));
  const clubHint = useMemo(() => {
    const live = rows.filter((r) => !r.deleted);
    const m = clubMismatches(live);
    return new Map([...m].map(([i, club]) => [live[i]!.id, club]));
  }, [rows]);
  const deletions = rows.filter((r) => r.deleted && r.id > 0).length;
  const set = (id: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const move = (from: number, to: number) =>
    setRows((rs) => {
      if (to < 0 || to >= rs.length || from === to) return rs;
      const next = rs.slice();
      const [r] = next.splice(from, 1);
      next.splice(to, 0, r!);
      return next;
    });
  const addRow = () => {
    const id = nextId.current--;
    setRows((rs) => [...rs, { id, name: "", club: "", seed: null, divisionId: defaultDivisionId, poolName: null, locked: false }]);
    requestAnimationFrame(() => document.getElementById(`name-${id}`)?.focus());
  };
  const remove = (r: Row) => (r.id < 0 ? setRows((rs) => rs.filter((x) => x.id !== r.id)) : set(r.id, { deleted: !r.deleted }));
  const seedInOrder = () => {
    let n = 0;
    setRows((rs) => rs.map((r) => (r.deleted ? r : { ...r, seed: ++n })));
  };

  const save = () =>
    start(async () => {
      const res = await saveTeamsAction(
        tid,
        live.map(({ id, name, club, seed, divisionId }) => ({ id, name, club, seed, divisionId })),
        rows.filter((r) => r.deleted && r.id > 0).map((r) => r.id),
      );
      if (res.ok) {
        toast.success(res.message);
        router.refresh();
      } else toast.error(res.message, { duration: 8000 });
    });

  return (
    <section className="flex flex-col gap-4 rounded-xl border bg-card py-6 text-card-foreground shadow-sm" aria-label="Teams">
      <div className="flex flex-wrap items-start justify-between gap-3 px-6">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg leading-none font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground">Seed 1 = strongest. Drag rows into order, then Seed in order to number them.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={!live.length} onClick={seedInOrder} title="Number every team 1, 2, 3… from top to bottom">
            <ListOrdered /> Seed in order
          </Button>
          <Button type="button" onClick={save} disabled={pending || !dirty}>
            {pending ? <Loader2 className="animate-spin" /> : <Save />}
            {pending ? "Saving…" : dirty ? "Save all" : "Saved"}
          </Button>
        </div>
      </div>
      {(dirty || dupes.size > 0) && (
        <div className="flex flex-col gap-1 px-6 text-sm">
          {dirty && (
            <p className="font-medium text-warning">
              Unsaved changes{deletions ? ` (${deletions} team${deletions > 1 ? "s" : ""} to delete)` : ""} — press Save all.
            </p>
          )}
          {dupes.size > 0 && <p className="text-warning">Seed {[...dupes].join(", ")} is used more than once.</p>}
        </div>
      )}

      {rows.length === 0 ? (
        <p className="px-6 text-muted-foreground">No teams yet. Add one or import a list below.</p>
      ) : (
        <ol className="flex flex-col divide-y border-t">
          {rows.map((team, i) => (
            <li
              key={team.id}
              onDragOver={(e) => {
                if (dragging === null) return;
                e.preventDefault();
                setOver(i);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragging !== null) move(dragging, i);
                setDragging(null);
                setOver(null);
              }}
              className={cn(
                "flex gap-2 py-3 pr-6 pl-2 transition-colors",
                team.deleted && "bg-destructive/5",
                over === i && dragging !== null && dragging !== i && (dragging < i ? "border-b-2 border-b-primary" : "border-t-2 border-t-primary"),
                dragging === i && "opacity-50",
              )}
            >
              <div className="flex shrink-0 flex-col items-center justify-center">
                <button
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    setDragging(i);
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onDragEnd={() => {
                    setDragging(null);
                    setOver(null);
                  }}
                  aria-label={`Drag ${team.name || "new team"} to reorder`}
                  className="hidden cursor-grab touch-none rounded p-1 text-muted-foreground hover:bg-accent active:cursor-grabbing sm:block"
                >
                  <GripVertical className="size-4" />
                </button>
                <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move ${team.name || "new team"} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                  <ArrowUp />
                </Button>
                <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move ${team.name || "new team"} down`} disabled={i === rows.length - 1} onClick={() => move(i, i + 1)}>
                  <ArrowDown />
                </Button>
              </div>
              <div className={cn("grid min-w-0 flex-1 grid-cols-[1fr_5rem] gap-2 sm:grid-cols-[2fr_1.5fr_4.5rem_auto_auto] sm:items-end", team.deleted && "opacity-60")}>
                <Field className="gap-1.5">
                  <FieldLabel htmlFor={`name-${team.id}`} className="text-xs text-muted-foreground">
                    Name {team.id < 0 && <Badge variant="success">New</Badge>}
                  </FieldLabel>
                  <Input
                    id={`name-${team.id}`}
                    value={team.name}
                    disabled={team.deleted}
                    aria-invalid={!team.deleted && !team.name.trim() ? true : undefined}
                    onChange={(e) => set(team.id, { name: e.target.value })}
                    className={cn("h-10", team.deleted && "line-through")}
                  />
                </Field>
                <Field className="gap-1.5">
                  <FieldLabel htmlFor={`seed-${team.id}`} className="text-xs text-muted-foreground">
                    Seed
                  </FieldLabel>
                  <Input
                    id={`seed-${team.id}`}
                    type="number"
                    min={1}
                    inputMode="numeric"
                    value={team.seed ?? ""}
                    disabled={team.deleted}
                    aria-invalid={!team.deleted && team.seed !== null && dupes.has(team.seed) ? true : undefined}
                    onChange={(e) => set(team.id, { seed: e.target.value ? Number(e.target.value) : null })}
                    className="h-10"
                  />
                </Field>
                <Field className="col-span-2 gap-1.5 sm:col-span-1 sm:col-start-2 sm:row-start-1">
                  <FieldLabel htmlFor={`club-${team.id}`} className="text-xs text-muted-foreground">
                    Club
                  </FieldLabel>
                  <Input
                    id={`club-${team.id}`}
                    value={team.club}
                    disabled={team.deleted}
                    aria-describedby={clubHint.has(team.id) ? `club-hint-${team.id}` : undefined}
                    onChange={(e) => set(team.id, { club: e.target.value })}
                    className="h-10"
                  />
                  {clubHint.has(team.id) && (
                    <p id={`club-hint-${team.id}`} className="text-xs text-warning">
                      Check the club — similar teams are in{" "}
                      <button type="button" className="font-semibold underline underline-offset-2" onClick={() => set(team.id, { club: clubHint.get(team.id)! })}>
                        {clubHint.get(team.id)}
                      </button>
                    </p>
                  )}
                </Field>
                <div className="flex items-center gap-2">
                  {team.deleted ? (
                    <Badge variant="destructive">Will be deleted</Badge>
                  ) : (
                    <Badge variant={team.poolName ? "gold" : "outline"} className="h-6">
                      {team.poolName ?? "No pool"}
                    </Badge>
                  )}
                  {divisions && (
                    <NativeSelect
                      aria-label="Division"
                      value={team.divisionId}
                      disabled={team.locked || team.deleted}
                      onChange={(e) => set(team.id, { divisionId: Number(e.target.value) })}
                      wrapperClassName="w-24"
                      className="h-10 text-sm"
                    >
                      {divisions.map((d) => (
                        <NativeSelectOption key={d.id} value={d.id}>
                          {d.code}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  )}
                </div>
                <div className="flex justify-end">
                  {team.deleted ? (
                    <Button type="button" variant="outline" size="icon" aria-label={`Keep ${team.name}`} title="Undo delete" onClick={() => remove(team)}>
                      <Undo2 />
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="outline-destructive"
                      size="icon"
                      disabled={team.locked}
                      title={team.locked ? "The pool schedule exists; clear it before deleting teams." : "Delete (on Save all)"}
                      aria-label={`Delete ${team.name || "new team"}`}
                      onClick={() => remove(team)}
                    >
                      <Trash2 />
                    </Button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 px-6">
        <Button type="button" variant="outline" onClick={addRow}>
          <Plus /> Add team
        </Button>
        {dirty && (
          <Button type="button" onClick={save} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : <Save />} Save all
          </Button>
        )}
      </div>
    </section>
  );
}
