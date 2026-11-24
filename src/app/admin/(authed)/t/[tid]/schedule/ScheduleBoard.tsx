"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { CircleX, ClipboardPen, Hand, Info, Pencil, Pin, RotateCcw, TriangleAlert, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { ScoreDialog } from "../scores/ScoreDialog";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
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
  /** No team yet: the name is what the side waits on ("Winner of M39"). */
  openA?: boolean;
  openB?: boolean;
  openWork?: boolean;
  /** Start (actual or estimated), ms; for ordering placeholders. */
  at?: number | null;
  work: string | null;
  time: string;
  notBeforeInput: string | null;
  /** Own expected length; null = the site default. */
  minutes: number | null;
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
  /** Site default match length (minutes). */
  defaultMinutes: number;
  /** Swiss matches not drawn yet, at their held numbers. */
  placeholders?: BoardPlaceholder[];
}

export interface BoardPlaceholder {
  number: number;
  courtId: number | null;
  /** "Swiss 1-1 TBD". */
  label: string;
  stage: string;
  at: number | null;
  time: string;
}

/** A team name; a side with no team yet shows its source in grey italics. */
function TeamName({ name, open }: { name: string; open?: boolean }) {
  return open ? (
    <span className="font-normal text-muted-foreground italic">
      {name}
    </span>
  ) : (
    <>{name}</>
  );
}

/** A Swiss match that isn't drawn yet: read-only until the draw is published. */
function PlaceholderCard({ p }: { p: BoardPlaceholder }) {
  return (
    <article className="rounded-xl border-2 border-dashed bg-card/60 p-3 text-sm" aria-label={`M${p.number}, not drawn yet`}>
      <span className="flex w-full items-center justify-between gap-2">
        <span className="font-bold">M{p.number}</span>
        <Badge variant="secondary" className="max-w-28 truncate">
          {p.stage}
        </Badge>
        <span className="font-semibold">{p.time}</span>
      </span>
      <span className="mt-1 block leading-snug text-muted-foreground italic">
        {p.label} <span className="not-italic">vs</span> {p.label}
      </span>
      <span className="mt-1 block text-xs text-muted-foreground">Not drawn yet: fills in when the draw is published.</span>
    </article>
  );
}

export function ScheduleBoard({ tid, courts, matches, teams, pools, undo, defaultMinutes, placeholders = [] }: Props) {
  const [selected, setSelected] = useState<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [filter, setFilter] = useState<string>("all");
  const movedCount = matches.filter((m) => m.movedByHand).length;
  const [editing, setEditing] = useState<BoardMatch | null>(null);
  const [scoring, setScoring] = useState<number | null>(null);
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const columns = useMemo(() => {
    // Undrawn Swiss matches sit before the first match that starts after them.
    const slot = (items: BoardMatch[], courtId: number | null) => {
      const before = new Map<number, BoardPlaceholder[]>();
      const end: BoardPlaceholder[] = [];
      for (const p of placeholders.filter((x) => x.courtId === courtId)) {
        const next = items.find((m) => (m.at ?? Infinity) > (p.at ?? Infinity));
        if (next) before.set(next.id, [...(before.get(next.id) ?? []), p]);
        else end.push(p);
      }
      return { before, end };
    };
    const cols = courts.map((c) => {
      const items = matches.filter((m) => m.courtId === c.id);
      return { id: c.id as number | null, name: c.name, items, ph: slot(items, c.id) };
    });
    const loose = matches.filter((m) => m.courtId === null);
    if (loose.length || selected !== null || dragging !== null || placeholders.some((p) => p.courtId === null))
      cols.push({ id: null, name: "No court", items: loose, ph: slot(loose, null) });
    return cols;
  }, [courts, matches, selected, dragging, placeholders]);

  const active = dragging ?? selected;
  const activeMatch = matches.find((m) => m.id === active) ?? null;

  const handle = (p: Promise<ActionResult>) =>
    startTransition(async () => {
      const res = await p;
      if (!res.ok) toast.error(res.message);
      else if (res.message) toast.success(res.message);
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
    active === null ? null : <DropZone key={`z-${courtId}-${beforeId}`} label={label} onPlace={() => place(courtId, beforeId)} />;

  return (
    <div className="flex flex-col gap-4">
      <ScoreDialog
        tid={tid}
        matchId={scoring}
        onOpenMatch={setScoring}
        onClose={(saved) => {
          setScoring(null);
          if (saved) router.refresh();
        }}
      />
      <ToggleGroup type="single" variant="outline" size="sm" value={filter} onValueChange={(v) => v && setFilter(v)} aria-label="Highlight pool" className="flex-wrap gap-2 shadow-none">
        {[{ id: "all", name: "All" }, ...pools.map((p) => ({ id: String(p.id), name: p.name })), ...(movedCount ? [{ id: "moved", name: `Moved by hand (${movedCount})` }] : [])].map((p) => (
          <ToggleGroupItem key={p.id} value={p.id} className="flex-none rounded-md! border! px-3">
            {p.name}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>

      <p className="text-sm text-muted-foreground">Tap a match, then tap “Place here” where it should go. On a computer you can also drag. Times are estimates from each court’s queue.</p>

      {(undo || movedCount > 0) && (
        <Alert>
          <Info />
          <AlertDescription className="flex flex-col gap-2 text-foreground sm:flex-row sm:items-center sm:justify-between">
            <span>
              {movedCount > 0 ? (
                <>
                  <strong>
                    {movedCount} match{movedCount === 1 ? "" : "es"} moved by hand
                  </strong>{" "}
                  (marked with a hand). Times and conflicts reflect your changes.
                </>
              ) : (
                "Schedule matches the computed order."
              )}
            </span>
            <span className="flex flex-wrap gap-2">
              {undo && (
                <Button variant="outline" size="sm" disabled={pending} title={`${undo.actor}, ${undo.ago}`} onClick={() => handle(undoAction(tid))}>
                  <Undo2 /> Undo: {undo.label}
                </Button>
              )}
              {movedCount > 0 && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="outline-destructive" size="sm" disabled={pending}>
                      <RotateCcw /> Reset to computed
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Reset the schedule?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Put all {movedCount} hand-moved matches back where the scheduler placed them. You can undo this.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction variant="destructive" onClick={() => handle(resetScheduleAction(tid))}>
                        Reset schedule
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </span>
          </AlertDescription>
        </Alert>
      )}

      <div className={cn("-mx-4 overflow-x-auto px-4 pb-24", pending && "opacity-60")} aria-busy={pending}>
        <div className="flex gap-3">
          {columns.map((col) => (
            <section key={col.id ?? "none"} className="flex w-64 shrink-0 flex-col gap-2" aria-label={col.name}>
              <h3 className="sticky top-0 flex items-center justify-between rounded-lg bg-primary px-3 py-2 font-semibold text-primary-foreground">
                {col.name} <span className="text-sm font-normal opacity-70">{col.items.length + [...col.ph.before.values()].flat().length + col.ph.end.length}</span>
              </h3>
              {col.items.map((m, i) => {
                const prevId = col.items[i - 1]?.id;
                const isActive = m.id === active;
                const dim = filter === "moved" ? !m.movedByHand : filter !== "all" && String(m.poolId) !== filter;
                return (
                  <div key={m.id} className="flex flex-col gap-2">
                    {col.ph.before.get(m.id)?.map((p) => <PlaceholderCard key={`ph-${p.number}`} p={p} />)}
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
                      className={cn(
                        "rounded-xl border-2 bg-card p-3 shadow-xs transition",
                        isActive
                          ? "border-ring ring-4 ring-ring/25"
                          : m.severity === "error"
                            ? "border-destructive"
                            : m.severity === "warning"
                              ? "border-warning"
                              : m.movedByHand
                                ? "border-dashed border-link"
                                : "border-border",
                        dim && "opacity-40",
                      )}
                    >
                      <button type="button" className="flex w-full flex-col items-start gap-1 text-left" aria-pressed={isActive} onClick={() => setSelected(isActive ? null : m.id)}>
                        <span className="flex w-full items-center justify-between gap-2 text-sm">
                          <span className="font-bold">M{m.number}</span>
                          <Badge variant={m.stageType === "bracket" ? "gold" : m.stageType === "swiss" ? "secondary" : "outline"} className="max-w-28 truncate">
                            {m.label}
                          </Badge>
                          <span className="flex items-center gap-1 font-semibold">
                            {m.pinned && <Pin className="size-3.5" aria-label="Pinned start time" />}
                            {m.time}
                          </span>
                        </span>
                        <span className="leading-snug font-semibold">
                          <TeamName name={m.teamA} open={m.openA} /> <span className="font-normal text-muted-foreground">vs</span>{" "}
                          <TeamName name={m.teamB} open={m.openB} />
                        </span>
                        <span className="text-sm text-muted-foreground">
                          Work: {m.openWork ? <span className="italic">{m.work}</span> : (m.work ?? "—")}
                        </span>
                        <span className="flex flex-wrap gap-1">
                          {m.movedByHand && (
                            <Badge className="bg-link text-white">
                              <Hand /> Moved by hand
                            </Badge>
                          )}
                          {m.status !== "scheduled" && <Badge variant={m.status === "live" ? "live" : "success"}>{m.status.toUpperCase()}</Badge>}
                        </span>
                        {m.problems.map((p) => (
                          <span key={p} className={cn("flex items-start gap-1 text-sm font-medium", m.severity === "error" ? "text-destructive" : "text-gold-ink")}>
                            {m.severity === "error" ? <CircleX className="mt-0.5 size-3.5 shrink-0" /> : <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />}
                            {p}
                          </span>
                        ))}
                      </button>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <Button type="button" variant="outline" size="sm" onClick={() => setScoring(m.id)}>
                          <ClipboardPen /> Score
                        </Button>
                        <Button type="button" variant="outline" size="sm" onClick={() => setEditing(m)}>
                          <Pencil /> Edit
                        </Button>
                      </div>
                    </article>
                  </div>
                );
              })}
              {col.ph.end.map((p) => (
                <PlaceholderCard key={`ph-${p.number}`} p={p} />
              ))}
              {col.items[col.items.length - 1]?.id !== active && zone(col.id, null, col.items.length ? "Place at end" : "Place here")}
            </section>
          ))}
        </div>
      </div>

      {selected !== null && activeMatch && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t-4 border-ring bg-popover px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-2xl" role="status">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">Moving M{activeMatch.number}: tap “Place here”.</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setEditing(activeMatch)}>
                Edit
              </Button>
              <Button size="sm" onClick={() => setSelected(null)}>
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}

      <EditDialog
        defaultMinutes={defaultMinutes}
        match={editing}
        teams={teams}
        courts={courts}
        onClose={() => setEditing(null)}
        onSave={(edit, courtId) => {
          const m = editing!;
          setEditing(null);
          setSelected(null);
          handle(updateMatchAction(tid, m.id, edit, courtId !== m.courtId ? courtId : undefined));
        }}
      />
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
      className={cn(
        "min-h-12 w-full rounded-xl border-2 border-dashed text-sm font-semibold transition-colors",
        over ? "border-ring bg-ring/10 text-link" : "border-input text-muted-foreground hover:border-ring hover:text-foreground",
      )}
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
  defaultMinutes,
}: {
  match: BoardMatch | null;
  teams: { id: number; name: string }[];
  courts: { id: number; name: string }[];
  onClose: () => void;
  onSave: (edit: { teamAId: number | null; teamBId: number | null; workTeamId: number | null; notBefore: string | null; minutes: number | null }, courtId: number | null) => void;
  defaultMinutes: number;
}) {
  const num = (v: FormDataEntryValue | null) => (v && v !== "" ? Number(v) : null);
  return (
    <Dialog open={!!match} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        {match && (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              onSave(
                {
                  teamAId: num(fd.get("teamA")),
                  teamBId: num(fd.get("teamB")),
                  workTeamId: num(fd.get("work")),
                  notBefore: (fd.get("notBefore") as string) || null,
                  minutes: num(fd.get("minutes")),
                },
                num(fd.get("court")),
              );
            }}
          >
            <DialogHeader>
              <DialogTitle>Edit M{match.number}</DialogTitle>
              <DialogDescription>{match.label}</DialogDescription>
            </DialogHeader>
            {(["teamA", "teamB"] as const).map((k, i) => (
              <Field key={k} className="gap-1.5">
                <FieldLabel htmlFor={`edit-${k}`}>Team {i === 0 ? "A" : "B"}</FieldLabel>
                <NativeSelect id={`edit-${k}`} name={k} defaultValue={(i === 0 ? match.teamAId : match.teamBId) ?? ""}>
                  <NativeSelectOption value="">{(i === 0 ? match.openA : match.openB) ? (i === 0 ? match.teamA : match.teamB) : "Not set"}</NativeSelectOption>
                  {teams.map((t) => (
                    <NativeSelectOption key={t.id} value={t.id}>
                      {t.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            ))}
            <Field className="gap-1.5">
              <FieldLabel htmlFor="edit-work">Work team</FieldLabel>
              <NativeSelect id="edit-work" name="work" defaultValue={match.workTeamId ?? ""}>
                <NativeSelectOption value="">None</NativeSelectOption>
                {teams.map((t) => (
                  <NativeSelectOption key={t.id} value={t.id}>
                    {t.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field className="gap-1.5">
              <FieldLabel htmlFor="edit-court">Court</FieldLabel>
              <NativeSelect id="edit-court" name="court" defaultValue={match.courtId ?? ""}>
                {courts.map((c) => (
                  <NativeSelectOption key={c.id} value={c.id}>
                    {c.name}
                  </NativeSelectOption>
                ))}
                <NativeSelectOption value="">No court</NativeSelectOption>
              </NativeSelect>
              <FieldDescription>Changing court puts the match at the end of that court’s queue.</FieldDescription>
            </Field>
            <Field className="gap-1.5">
              <FieldLabel htmlFor="edit-notBefore">Don’t start before (optional)</FieldLabel>
              <Input id="edit-notBefore" name="notBefore" type="datetime-local" defaultValue={match.notBeforeInput ?? ""} />
              <FieldDescription>Pins the earliest start; later matches on the court shift with it. Clear it to unpin.</FieldDescription>
            </Field>
            <Field className="gap-1.5">
              <FieldLabel htmlFor="edit-minutes">Expected length (minutes)</FieldLabel>
              <Input id="edit-minutes" name="minutes" type="number" min={5} max={600} inputMode="numeric" defaultValue={match.minutes ?? ""} placeholder={`${defaultMinutes} (default)`} className="w-40" />
              <FieldDescription>Used for time estimates. Leave empty for the default of {defaultMinutes} minutes.</FieldDescription>
            </Field>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit">Save</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
