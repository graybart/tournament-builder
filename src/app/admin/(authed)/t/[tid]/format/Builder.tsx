"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  CircleAlert,
  Hammer,
  LayoutList,
  Loader2,
  Network,
  Pencil,
  Plus,
  Save,
  Table2,
  TriangleAlert,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { describeFormat, describeStageFormat } from "@/lib/formats";
import { roundName } from "@/engine/bracket";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  BO3,
  KIND_LABEL,
  TWO_SETS,
  blockOf,
  bracketMatches,
  checkPlan,
  compactRange,
  newId,
  poolSizesOf,
  seedRange,
  srcLabel,
  swissGroups,
  waveGroupsOf,
  bracketRoundCount,
  teamEdges,
  type FormatPlan,
  type PlanBlock,
  type PlanPhase,
  type Src,
} from "@/engine/plan";
import { BlockEditor, type EditorCtx } from "./BlockEditor";
import { GridView } from "./GridView";
import { buildPlanAction, savePlanAction } from "./actions";
import { TemplatesMenu, type TemplateRow } from "./Templates";

type View = "rounds" | "canvas" | "grid";
const VIEW_KEY = "tb-format-view";

export interface BuilderProps {
  tid: number;
  divisionId: number;
  initial: FormatPlan;
  built: FormatPlan | null;
  /** The division already has stages from before the builder (or from another plan). */
  hasStages: boolean;
  locked: boolean;
  /** Which match locks it, e.g. "Match #12 (Pool Play)". */
  lockedBy?: string | null;
  templates?: TemplateRow[];
  ctx: EditorCtx;
  /** Running-the-day controls for built stages, by plan block id (draws, ties, bracket lines). */
  live?: Record<string, { node: React.ReactNode; alert?: string }>;
  /** Open this stage's panel on load (after a live action). */
  openBlock?: string | null;
  openTab?: "setup" | "live" | null;
}

export function newBlock(kind: PlanBlock["kind"], plan: FormatPlan, seeds: number): PlanBlock {
  const n = (base: string) => {
    const used = new Set(plan.blocks.map((b) => b.name));
    if (!used.has(base)) return base;
    for (let i = 2; ; i++) if (!used.has(`${base} ${i}`)) return `${base} ${i}`;
  };
  if (kind === "pools")
    return {
      id: newId("p"),
      kind,
      name: n("Pool Play"),
      teams: seedRange(1, seeds || 8),
      poolCount: Math.max(1, Math.round((seeds || 8) / 4)),
      poolNames: [],
      courtIds: [],
      start: null,
      every: null,
      order: null,
      format: TWO_SETS,
      tiebreakers: ["matchWins", "pointDiff"],
      crossPool: ["matchWinPct", "setPct", "pointDiff"],
    };
  if (kind === "swiss") {
    const count = Math.max(2, Math.min(16, seeds - (seeds % 2)) || 8);
    return {
      id: newId("s"),
      kind,
      name: n("Swiss"),
      teams: seedRange(1, count),
      format: BO3,
      // Three rounds where 0-2 teams stop: the usual record-group Swiss.
      eliminateAtLosses: 2,
      avoidRematches: true,
      ranking: { mode: "tiers", tiebreakers: ["pointDiff", "setPct"], separateFinalOpponents: false },
      rounds: [
        { pairing: "fold", format: null, waves: [{ label: "1A", start: null, courtIds: [], refs: { kind: "none" } }] },
        { pairing: "draw", format: null, waves: ["2A", "2B"].map((label) => ({ label, start: null, courtIds: [], refs: { kind: "none" as const } })) },
        { pairing: "draw", format: null, waves: ["3A", "3B"].map((label) => ({ label, start: null, courtIds: [], refs: { kind: "none" as const } })) },
      ],
    };
  }
  return {
    id: newId("k"),
    kind,
    name: n("Bracket"),
    lines: seedRange(1, Math.min(8, Math.max(2, seeds || 8))),
    thirdPlace: false,
    roundsToPlay: null,
    format: BO3,
    roundFormats: [],
    rounds: [],
    guard: null,
    matches: {},
  };
}

/**
 * Put any Swiss round that isn't in a round of the day into the round after the previous one
 * (adding rounds of the day as needed), so later Swiss rounds never sit unplaced.
 */
export function placeSwissRounds(plan: FormatPlan, blockId: string): FormatPlan {
  const b = plan.blocks.find((x) => x.id === blockId);
  if (!b || b.kind !== "swiss") return plan;
  let phases = plan.phases.map((ph) => ({ ...ph, items: [...ph.items] }));
  const phaseOf = (round: number) => phases.findIndex((ph) => ph.items.some((i) => i.block === b.id && (i.round ?? 1) === round));
  for (let r = 1; r <= b.rounds.length; r++) {
    if (phaseOf(r) >= 0) continue;
    const prev = r > 1 ? phaseOf(r - 1) : -1;
    let at = prev + 1;
    if (at >= phases.length) {
      phases = [...phases, { id: newId("ph"), name: `Round ${phases.length + 1}`, items: [] }];
      at = phases.length - 1;
    }
    phases[at]!.items.push({ block: b.id, round: r });
  }
  // Rounds that no longer exist come off the board.
  phases = phases.map((ph) => ({ ...ph, items: ph.items.filter((i) => i.block !== b.id || (i.round ?? 1) <= b.rounds.length) }));
  return { ...plan, phases };
}

/** "Seeds 1–16", "Swiss 1st–8th", or the first few labels. */
export function teamsSummary(srcs: Src[], plan: FormatPlan, teamName: (id: number) => string): string {
  if (!srcs.length) return "No teams yet";
  if (srcs.every((s) => s.kind === "seed")) return `Seeds ${compactRange(srcs.map((s) => (s as { seed: number }).seed))}`;
  const labels = srcs.map((s) => srcLabel(s, plan, teamName));
  return labels.length > 4 ? `${labels.slice(0, 3).join(", ")} +${labels.length - 3} more` : labels.join(", ");
}

export function Builder({ tid, divisionId, initial, built, hasStages, locked, lockedBy = null, templates = [], ctx, live = {}, openBlock = null, openTab = null }: BuilderProps) {
  const router = useRouter();
  const [plan, setPlan] = useState<FormatPlan>(initial);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const [view, setView] = useState<View>("rounds");
  const [editing, setEditingRaw] = useState<string | null>(openBlock && initial.blocks.some((b) => b.id === openBlock) ? openBlock : null);
  const [tab, setTab] = useState<"setup" | "live">(openTab === "live" ? "live" : "setup");
  /** Open a stage; built stages open on their live controls once anything is scheduled. */
  const setEditing = (id: string | null, t?: "setup" | "live") => {
    setEditingRaw(id);
    setTab(t ?? (id && live[id] && locked ? "live" : "setup"));
  };
  const [confirmBuild, setConfirmBuild] = useState(false);
  const [pending, start] = useTransition();
  useEffect(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY) as View | null;
      if (v === "rounds" || v === "canvas" || v === "grid") setView(v);
    } catch {}
  }, []);
  const pickView = (v: View) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {}
  };

  const json = JSON.stringify(plan);
  const dirty = json !== saved;
  const isBuilt = !!built && JSON.stringify(built) === json;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const teamName = (id: number) => ctx.teams.find((t) => t.id === id)?.name ?? "Team";
  const issues = useMemo(() => checkPlan(plan, { seeds: ctx.seeds, teams: ctx.teams }), [plan, ctx.seeds, ctx.teams]);
  const errors = issues.filter((i) => i.level === "error");

  const update = (fn: (p: FormatPlan) => FormatPlan) => setPlan((p) => fn(structuredClone(p)));
  const setBlock = (b: PlanBlock) => update((p) => placeSwissRounds({ ...p, blocks: p.blocks.map((x) => (x.id === b.id ? b : x)) }, b.id));
  const removeBlock = (id: string) => {
    update((p) => ({
      ...p,
      blocks: p.blocks.filter((b) => b.id !== id),
      phases: p.phases.map((ph) => ({ ...ph, items: ph.items.filter((i) => i.block !== id) })),
    }));
    setEditing(null);
  };
  const addBlock = (kind: PlanBlock["kind"], phaseId: string | null) => {
    const b = newBlock(kind, plan, ctx.seeds);
    update((p) => {
      let phases = p.phases;
      let target = phaseId;
      if (!target) {
        target = newId("ph");
        phases = [...phases, { id: target, name: `Round ${phases.length + 1}`, items: [] }];
      }
      const next = { ...p, blocks: [...p.blocks, b], phases: phases.map((ph) => (ph.id === target ? { ...ph, items: [...ph.items, kind === "swiss" ? { block: b.id, round: 1 } : { block: b.id }] } : ph)) };
      return placeSwissRounds(next, b.id);
    });
    setEditing(b.id);
  };
  const addPhase = () => update((p) => ({ ...p, phases: [...p.phases, { id: newId("ph"), name: `Round ${p.phases.length + 1}`, items: [] }] }));

  const save = () =>
    start(async () => {
      const r = await savePlanAction(tid, divisionId, plan);
      if (r.ok) {
        setSaved(json);
        toast.success(r.message);
      } else toast.error(r.message);
    });
  const build = () =>
    start(async () => {
      const r = await buildPlanAction(tid, divisionId, plan);
      setConfirmBuild(false);
      if (r.ok) {
        setSaved(json);
        toast.success(r.message);
        router.refresh();
      } else toast.error(r.message, { duration: 8000 });
    });

  const editingBlock = editing ? blockOf(plan, editing) : undefined;

  return (
    <div className="flex flex-col gap-4">
      <div className="sticky top-0 z-20 -mx-4 flex flex-wrap items-center gap-2 border-b bg-background/95 px-4 py-2 backdrop-blur">
        <ToggleGroup type="single" variant="outline" size="sm" value={view} onValueChange={(v) => v && pickView(v as View)} aria-label="Builder view">
          <ToggleGroupItem value="rounds" className="px-3">
            <LayoutList /> Rounds
          </ToggleGroupItem>
          <ToggleGroupItem value="canvas" className="px-3">
            <Network /> Flow
          </ToggleGroupItem>
          <ToggleGroupItem value="grid" className="px-3">
            <Table2 /> Grid
          </ToggleGroupItem>
        </ToggleGroup>
        <span className="text-sm text-muted-foreground">
          {dirty ? <span className="font-semibold text-warning">Unsaved changes</span> : isBuilt ? "Built — this is what’s on the schedule" : built || hasStages ? "Saved draft — not built yet" : "Saved draft"}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          <TemplatesMenu
            tid={tid}
            divisionId={divisionId}
            plan={plan}
            templates={templates}
            hasDraft={plan.blocks.length > 0}
            onLoad={(p) => {
              setEditing(null);
              setPlan(p);
            }}
          />
          <Button type="button" variant="outline" size="sm" onClick={save} disabled={pending || !dirty}>
            {pending ? <Loader2 className="animate-spin" /> : <Save />} Save draft
          </Button>
          <Button type="button" size="sm" onClick={() => setConfirmBuild(true)} disabled={pending || locked || errors.length > 0 || !plan.blocks.length || isBuilt}>
            <Hammer /> Build schedule
          </Button>
        </div>
      </div>

      {locked && (
        <p className="flex items-start gap-2 rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
          {lockedBy ? `${lockedBy} has a score` : "Matches in this division have scores"}, so the format can’t be rebuilt (if those are test scores, clear them on the Scores tab). Move matches and change times on the Schedule tab; set Swiss draws below.
        </p>
      )}

      {issues.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-lg border p-3 text-sm" aria-label="Checks">
          {issues.map((i, k) => (
            <li key={k} className="flex items-start gap-2">
              {i.level === "error" ? <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />}
              <span>
                {i.message}
                {i.block && (
                  <Button type="button" variant="link" size="sm" className="ml-1 h-auto p-0" onClick={() => setEditing(i.block)}>
                    Edit
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {view === "rounds" && (
        <RoundsView plan={plan} update={update} teamName={teamName} onEdit={setEditing} onAdd={addBlock} onAddPhase={addPhase} courts={ctx.courts} />
      )}
      {view === "canvas" && <CanvasView plan={plan} teamName={teamName} onEdit={setEditing} onAdd={addBlock} update={update} />}
      {view === "grid" && <GridView plan={plan} ctx={ctx} update={update} onEdit={setEditing} />}

      <Sheet open={!!editingBlock} onOpenChange={(o) => !o && setEditing(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
          {editingBlock && (
            <>
              <SheetHeader>
                <SheetTitle>
                  <Badge variant="outline" className="mr-2">
                    {KIND_LABEL[editingBlock.kind]}
                  </Badge>
                  {editingBlock.name}
                </SheetTitle>
                <SheetDescription>
                  {tab === "live" && live[editingBlock.id]
                    ? "Running this stage: changes here take effect right away."
                    : "Changes apply to the draft. Save, then Build to put them on the schedule."}
                </SheetDescription>
              </SheetHeader>
              {live[editingBlock.id] && (
                <div className="px-4">
                  <ToggleGroup type="single" variant="outline" value={tab} onValueChange={(v) => v && setTab(v as "setup" | "live")} aria-label="Panel">
                    <ToggleGroupItem value="setup" className="px-3">
                      Setup
                    </ToggleGroupItem>
                    <ToggleGroupItem value="live" className="px-3">
                      Live {live[editingBlock.id]!.alert && <span className="size-2 rounded-full bg-warning" aria-label="needs attention" />}
                    </ToggleGroupItem>
                  </ToggleGroup>
                </div>
              )}
              <div className="px-4 pb-8">
                {tab === "live" && live[editingBlock.id] ? (
                  <div className="flex flex-col gap-4">
                    {dirty && <p className="rounded-md bg-warning/10 p-2 text-sm text-warning">You have unsaved setup changes. Save the draft before using live controls — they reload the page.</p>}
                    {live[editingBlock.id]!.node}
                  </div>
                ) : (
                  <BlockEditor plan={plan} block={editingBlock} onChange={setBlock} onDelete={() => removeBlock(editingBlock.id)} ctx={ctx} />
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      <AlertDialog open={confirmBuild} onOpenChange={setConfirmBuild}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Build the schedule from this plan?</AlertDialogTitle>
            <AlertDialogDescription>
              {built || hasStages
                ? "This replaces every stage and unplayed match in this division (pools, Swiss, brackets). Hand moves on the Schedule tab are lost."
                : "This creates the pools, Swiss rounds and brackets with their matches, courts and times."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => (e.preventDefault(), build())} disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : <Hammer />} Build
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ---------- item summaries ----------

function itemTitle(plan: FormatPlan, item: PlanPhase["items"][number]) {
  const b = blockOf(plan, item.block);
  if (!b) return "?";
  return b.kind === "swiss" ? `${b.name} · round ${item.round ?? 1}` : b.name;
}

function ItemBody({ plan, item, teamName, courts }: { plan: FormatPlan; item: PlanPhase["items"][number]; teamName: (id: number) => string; courts: { id: number; name: string }[] }) {
  const b = blockOf(plan, item.block);
  if (!b) return null;
  const cn_ = (ids: number[]) => ids.map((id) => courts.find((c) => c.id === id)?.name.replace(/^Court /, "Ct ") ?? "?").join(", ");
  if (b.kind === "pools") {
    const sizes = poolSizesOf(b);
    return (
      <div className="flex flex-col gap-1 text-sm">
        <span>
          <b>In:</b> {teamsSummary(b.teams, plan, teamName)}
        </span>
        <span>
          {b.poolCount} pool{b.poolCount > 1 ? "s" : ""} of {[...new Set(sizes)].join("/")} · {describeFormat(b.format)}
        </span>
        <span className="text-muted-foreground">
          {b.start ?? "Time not set"}
          {b.every ? `, every ${b.every} min` : ""} · {b.courtIds.length ? cn_(b.courtIds) : "Courts not set"}
        </span>
      </div>
    );
  }
  if (b.kind === "swiss") {
    const r = item.round ?? 1;
    const round = b.rounds[r - 1];
    if (!round) return <span className="text-sm text-destructive">This Swiss has no round {r}.</span>;
    const groups = r === 1 ? null : waveGroupsOf(b, r);
    const out = r === b.rounds.length ? `Out: final order 1–${b.teams.length}` : null;
    const eliminated = b.eliminateAtLosses && r > 1 ? swissGroups({ ...b, eliminateAtLosses: null }, r).filter((g) => g.losses >= b.eliminateAtLosses!) : [];
    return (
      <div className="flex flex-col gap-1 text-sm">
        {r === 1 && (
          <span>
            <b>In:</b> {teamsSummary(b.teams, plan, teamName)} · {round.pairing === "fold" ? "top half v bottom half" : "1v2, 3v4…"}
          </span>
        )}
        <ul className="flex flex-col gap-0.5">
          {round.waves.map((w, i) => (
            <li key={i}>
              <Badge variant="outline" className="mr-1">
                {w.label}
              </Badge>
              {groups ? <>{(groups[i] ?? []).map((g) => `${g.wins}-${g.losses}`).join(" + ") || "no"} group ·{" "}</> : null}
              <span className="text-muted-foreground">
                {w.start ?? "time?"} · {w.courtIds.length ? cn_(w.courtIds) : "courts?"}
              </span>
            </li>
          ))}
        </ul>
        {eliminated.length > 0 && <span className="text-muted-foreground">Sitting out: {eliminated.map((g) => `${g.wins}-${g.losses}`).join(", ")}</span>}
        <span className="text-muted-foreground">{describeFormat(round.format ?? b.format)}</span>
        {out && <span className="font-medium">{out}</span>}
      </div>
    );
  }
  const ms = bracketMatches(b);
  return (
    <div className="flex flex-col gap-1 text-sm">
      <span>
        <b>In:</b> {teamsSummary(b.lines, plan, teamName)}
      </span>
      <span>
        {b.lines.length} lines · {ms.length} matches{b.roundsToPlay ? ` · first ${b.roundsToPlay} round${b.roundsToPlay > 1 ? "s" : ""} only` : ""}
        {b.guard ? " · rematch guard" : ""}
      </span>
      <span className="text-muted-foreground">
        {describeStageFormat(
          b.format,
          Array.from({ length: bracketRoundCount(b) }, (_, i) => ({ name: roundName(i + 1, bracketRoundCount(b)).replace("Quarterfinals", "QF").replace("Semifinals", "SF"), format: b.roundFormats[i] })),
        )}
      </span>
      <span className="text-muted-foreground">{b.rounds[0]?.start ?? "Time not set"}</span>
    </div>
  );
}

function AddMenu({ onAdd, label = "Add" }: { onAdd: (k: PlanBlock["kind"]) => void; label?: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          <Plus /> {label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem onSelect={() => onAdd("pools")}>Pools</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAdd("swiss")}>Swiss</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAdd("bracket")}>Bracket</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ---------- rounds (AES-style) ----------

function RoundsView({
  plan,
  update,
  teamName,
  onEdit,
  onAdd,
  onAddPhase,
  courts,
}: {
  plan: FormatPlan;
  update: (fn: (p: FormatPlan) => FormatPlan) => void;
  teamName: (id: number) => string;
  onEdit: (id: string) => void;
  onAdd: (k: PlanBlock["kind"], phase: string | null) => void;
  onAddPhase: () => void;
  courts: { id: number; name: string }[];
}) {
  // Items (blocks, Swiss rounds) not placed in any round of the day.
  const placed = new Set(plan.phases.flatMap((p) => p.items.map((i) => `${i.block}:${i.round ?? 0}`)));
  const loose: { block: string; round?: number }[] = plan.blocks.flatMap((b): { block: string; round?: number }[] =>
    b.kind === "swiss"
      ? b.rounds.map((_, r) => ({ block: b.id, round: r + 1 })).filter((i) => !placed.has(`${i.block}:${i.round}`))
      : placed.has(`${b.id}:0`)
        ? []
        : [{ block: b.id }],
  );
  const move = (pi: number, ii: number, dir: -1 | 1) =>
    update((p) => {
      const item = p.phases[pi]!.items[ii]!;
      const target = pi + dir;
      if (!p.phases[target]) return p;
      p.phases[pi]!.items.splice(ii, 1);
      p.phases[target]!.items.push(item);
      return p;
    });
  const unplace = (pi: number, ii: number) =>
    update((p) => {
      p.phases[pi]!.items.splice(ii, 1);
      return p;
    });

  if (!plan.blocks.length && !plan.phases.length) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-8 text-center">
        <p className="font-semibold">No format yet</p>
        <p className="max-w-md text-sm text-muted-foreground">
          Build the day round by round. Add what plays first (pools, a Swiss, or a bracket), then add what those teams go to next. Every slot says where its team comes from.
        </p>
        <AddMenu label="Add the first stage" onAdd={(k) => onAdd(k, null)} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {plan.phases.map((ph, pi) => (
        <section key={ph.id} className="flex flex-col gap-2 rounded-xl border bg-card p-3 shadow-xs" aria-label={ph.name}>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">Round {pi + 1}</Badge>
            <Input
              aria-label={`Round ${pi + 1} name`}
              value={ph.name}
              onChange={(e) => update((p) => ({ ...p, phases: p.phases.map((x) => (x.id === ph.id ? { ...x, name: e.target.value } : x)) }))}
              className="h-8 max-w-xs font-semibold"
            />
            <div className="ml-auto flex gap-1">
              <AddMenu onAdd={(k) => onAdd(k, ph.id)} />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove round ${pi + 1}`}
                disabled={ph.items.length > 0}
                title={ph.items.length ? "Move or remove its stages first" : "Remove this round"}
                onClick={() => update((p) => ({ ...p, phases: p.phases.filter((x) => x.id !== ph.id) }))}
              >
                <X />
              </Button>
            </div>
          </div>
          {ph.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing in this round yet.</p>
          ) : (
            <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
              {ph.items.map((item, ii) => {
                const b = blockOf(plan, item.block);
                return (
                  <li key={`${item.block}-${item.round ?? 0}`} className="flex flex-col gap-2 rounded-lg border bg-background p-3">
                    <div className="flex items-start justify-between gap-2">
                      <button type="button" className="text-left font-semibold underline-offset-2 hover:underline" onClick={() => onEdit(item.block)}>
                        {b && (
                          <Badge variant="outline" className="mr-1.5">
                            {KIND_LABEL[b.kind]}
                          </Badge>
                        )}
                        {itemTitle(plan, item)}
                      </button>
                      <div className="flex shrink-0">
                        <Button type="button" variant="ghost" size="icon-xs" aria-label="Move to the previous round" disabled={pi === 0} onClick={() => move(pi, ii, -1)}>
                          <ArrowLeft />
                        </Button>
                        <Button type="button" variant="ghost" size="icon-xs" aria-label="Move to the next round" disabled={pi === plan.phases.length - 1} onClick={() => move(pi, ii, 1)}>
                          <ArrowRight />
                        </Button>
                        <Button type="button" variant="ghost" size="icon-xs" aria-label="Edit" onClick={() => onEdit(item.block)}>
                          <Pencil />
                        </Button>
                        <Button type="button" variant="ghost" size="icon-xs" aria-label="Take out of this round" onClick={() => unplace(pi, ii)}>
                          <X />
                        </Button>
                      </div>
                    </div>
                    <ItemBody plan={plan} item={item} teamName={teamName} courts={courts} />
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={onAddPhase}>
          <Plus /> Add a round
        </Button>
      </div>
      {loose.length > 0 && (
        <section className="flex flex-col gap-2 rounded-xl border border-dashed p-3" aria-label="Not placed">
          <p className="text-sm font-semibold">Not placed in a round</p>
          <ul className="flex flex-col gap-2">
            {loose.map((item) => (
              <li key={`${item.block}-${item.round ?? 0}`} className="flex flex-wrap items-center gap-2 text-sm">
                <button type="button" className="font-medium underline-offset-2 hover:underline" onClick={() => onEdit(item.block)}>
                  {itemTitle(plan, item)}
                </button>
                <span className="text-muted-foreground">Place in</span>
                {plan.phases.map((ph, pi) => (
                  <Button
                    key={ph.id}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7"
                    onClick={() => update((p) => ({ ...p, phases: p.phases.map((x) => (x.id === ph.id ? { ...x, items: [...x.items, item] } : x)) }))}
                  >
                    Round {pi + 1}
                  </Button>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// ---------- canvas ----------

function CanvasView({
  plan,
  teamName,
  onEdit,
  onAdd,
  update,
}: {
  plan: FormatPlan;
  teamName: (id: number) => string;
  onEdit: (id: string) => void;
  onAdd: (k: PlanBlock["kind"], phase: string | null) => void;
  update: (fn: (p: FormatPlan) => FormatPlan) => void;
}) {
  const [drag, setDrag] = useState<{ block: string; round?: number } | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  /** Move a stage (or one Swiss round) to another round of the day. */
  const moveTo = (phaseId: string) =>
    drag &&
    update((p) => {
      const same = (i: { block: string; round?: number }) => i.block === drag.block && (i.round ?? 0) === (drag.round ?? 0);
      const phases = p.phases.map((ph) => ({ ...ph, items: ph.items.filter((i) => !same(i)) }));
      return { ...p, phases: phases.map((ph) => (ph.id === phaseId ? { ...ph, items: [...ph.items, drag] } : ph)) };
    });
  const wrap = useRef<HTMLDivElement>(null);
  const boxes = useRef(new Map<string, HTMLElement>());
  const [lines, setLines] = useState<{ d: string; label: string; x: number; y: number; dashed: boolean }[]>([]);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const edges = teamEdges(plan);
  // Swiss rounds chain to their next round.
  const chains = plan.blocks.flatMap((b) => (b.kind === "swiss" ? b.rounds.slice(1).map((_, i) => ({ from: `${b.id}:${i + 1}`, to: `${b.id}:${i + 2}` })) : []));
  const lastKey = (id: string) => {
    const b = blockOf(plan, id);
    return b?.kind === "swiss" ? `${id}:${b.rounds.length}` : `${id}:0`;
  };
  const firstKey = (id: string) => (blockOf(plan, id)?.kind === "swiss" ? `${id}:1` : `${id}:0`);

  useLayoutEffect(() => {
    const draw = () => {
      const root = wrap.current;
      if (!root) return;
      const rb = root.getBoundingClientRect();
      setSize({ w: root.scrollWidth, h: root.scrollHeight });
      const pos = (k: string) => {
        const el = boxes.current.get(k);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { l: r.left - rb.left + root.scrollLeft, r: r.right - rb.left + root.scrollLeft, t: r.top - rb.top + root.scrollTop, b: r.bottom - rb.top + root.scrollTop };
      };
      const curve = (a: NonNullable<ReturnType<typeof pos>>, c: NonNullable<ReturnType<typeof pos>>) => {
        const forward = c.l >= a.r - 4;
        const x1 = forward ? a.r : a.l + (a.r - a.l) / 2;
        const y1 = forward ? (a.t + a.b) / 2 : a.b;
        const x2 = forward ? c.l : c.l + (c.r - c.l) / 2;
        const y2 = forward ? (c.t + c.b) / 2 : c.t;
        const mx = (x1 + x2) / 2;
        const d = forward ? `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}` : `M${x1},${y1} C${x1},${(y1 + y2) / 2} ${x2},${(y1 + y2) / 2} ${x2},${y2}`;
        return { d, x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
      };
      const out: typeof lines = [];
      for (const e of edges) {
        const a = pos(lastKey(e.from));
        const c = pos(firstKey(e.to));
        if (a && c) out.push({ ...curve(a, c), label: `${e.count}`, dashed: false });
      }
      for (const e of chains) {
        const a = pos(e.from);
        const c = pos(e.to);
        if (a && c) out.push({ ...curve(a, c), label: "", dashed: true });
      }
      setLines(out);
    };
    draw();
    const ro = new ResizeObserver(draw);
    if (wrap.current) ro.observe(wrap.current);
    window.addEventListener("resize", draw);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", draw);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(plan)]);

  if (!plan.phases.length) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-8 text-center">
        <p className="text-sm text-muted-foreground">Nothing to draw yet.</p>
        <AddMenu label="Add the first stage" onAdd={(k) => onAdd(k, null)} />
      </div>
    );
  }
  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2">
      <p className="mb-2 text-xs text-muted-foreground">Arrows show where teams go (numbers = how many). Drag a box to another round; click it to edit.</p>
      <div ref={wrap} className="relative flex min-w-max gap-10 py-2">
        <svg className="pointer-events-none absolute inset-0 text-muted-foreground" width={size.w} height={size.h} aria-hidden>
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="currentColor" />
            </marker>
          </defs>
          {lines.map((l, i) => (
            <g key={i}>
              <path d={l.d} fill="none" stroke="currentColor" strokeWidth={1.5} strokeDasharray={l.dashed ? "4 4" : undefined} markerEnd="url(#arrow)" />
              {l.label && (
                <g transform={`translate(${l.x},${l.y})`}>
                  <rect x={-11} y={-9} width={22} height={18} rx={9} className="fill-background stroke-border" />
                  <text textAnchor="middle" dy={4} className="fill-foreground text-[11px] font-semibold">
                    {l.label}
                  </text>
                </g>
              )}
            </g>
          ))}
        </svg>
        {plan.phases.map((ph, pi) => (
          <div
            key={ph.id}
            onDragOver={(e) => {
              if (!drag) return;
              e.preventDefault();
              setDropOn(ph.id);
            }}
            onDragLeave={() => setDropOn((d) => (d === ph.id ? null : d))}
            onDrop={(e) => {
              e.preventDefault();
              moveTo(ph.id);
              setDrag(null);
              setDropOn(null);
            }}
            className={cn("flex w-52 flex-col gap-3 rounded-lg p-1 transition-colors", dropOn === ph.id && "bg-primary/10 ring-2 ring-primary/40")}
          >
            <div className="text-xs font-bold tracking-wider text-muted-foreground uppercase">
              Round {pi + 1} · <span className="normal-case">{ph.name}</span>
            </div>
            {ph.items.map((item) => {
              const k = `${item.block}:${item.round ?? 0}`;
              const b = blockOf(plan, item.block);
              return (
                <button
                  key={k}
                  ref={(el) => {
                    if (el) boxes.current.set(k, el);
                    else boxes.current.delete(k);
                  }}
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    setDrag({ block: item.block, ...(item.round ? { round: item.round } : {}) });
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onDragEnd={() => {
                    setDrag(null);
                    setDropOn(null);
                  }}
                  onClick={() => onEdit(item.block)}
                  className={cn(
                    "relative z-10 flex cursor-grab flex-col gap-1 rounded-lg border-2 bg-card p-2.5 text-left shadow-sm transition-colors hover:border-primary active:cursor-grabbing",
                    b?.kind === "swiss" ? "border-gold/60" : b?.kind === "pools" ? "border-link/50" : "border-border",
                  )}
                >
                  <span className="text-sm font-semibold">{itemTitle(plan, item)}</span>
                  <span className="text-xs text-muted-foreground">
                    {b?.kind === "bracket"
                      ? `${b.lines.length} lines${b.roundsToPlay ? `, ${b.roundsToPlay} round` : ""}`
                      : b?.kind === "pools"
                        ? `${b.teams.length} teams, ${b.poolCount} pools`
                        : b?.kind === "swiss"
                          ? (item.round ?? 1) === 1
                            ? `${b.teams.length} teams`
                            : swissGroups(b, item.round ?? 1)
                                .map((g) => `${g.wins}-${g.losses}`)
                                .join(" · ")
                          : ""}
                  </span>
                  <span className="line-clamp-2 text-xs">
                    {b && (b.kind === "swiss" && (item.round ?? 1) > 1 ? "" : teamsSummary(b.kind === "bracket" ? b.lines : b.teams, plan, teamName))}
                  </span>
                </button>
              );
            })}
            <AddMenu onAdd={(k) => onAdd(k, ph.id)} />
          </div>
        ))}
      </div>
    </div>
  );
}
