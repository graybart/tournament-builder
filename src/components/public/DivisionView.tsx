"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Clock, Layers, MapPin } from "lucide-react";
import { ordinal } from "@/engine/seeding";
import type { SnapStage } from "@/lib/snapshot";
import type { View } from "@/lib/publicView";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLive } from "./LiveProvider";
import { Empty, Segmented, TeamLink, hrefs, pointPct, recordText, shortCourt } from "./bits";
import { StandingsMini } from "./StandingsMini";
import { SearchBox, TeamCard } from "./TeamsView";

const courtRange = (names: string[]) =>
  names.length > 3 ? `${shortCourt(names[0]!)}–${shortCourt(names.at(-1)!).replace("Ct ", "")}` : names.map(shortCourt).join(", ");

/** List of divisions (multi-division events). */
export function DivisionsList() {
  const { view, snap } = useLive();
  if (!snap.divisions.length) return <Empty>No divisions yet.</Empty>;
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-xl font-bold tracking-tight">Divisions</h1>
      <ul className="flex flex-col gap-2">
        {snap.divisions.map((d) => {
          const teams = view.teamsOfDivision(d.id).length;
          const courts = view.courtsOf(view.snap.matches.filter((m) => view.stageById.get(m.stageId)?.divisionId === d.id));
          return (
            <li key={d.id}>
              <Link
                prefetch={false}
                href={hrefs.division(view, d.id)}
                className="flex min-h-16 items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-xs transition-colors hover:bg-accent"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary text-sm font-black text-primary-foreground">
                  {(d.code || d.name).slice(0, 3)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{d.name}</span>
                  <span className="block text-sm text-muted-foreground">
                    {teams} teams{courts.length ? ` · ${courtRange(courts.map((c) => c.name))}` : ""}
                  </span>
                </span>
                <ChevronRight className="size-5 text-muted-foreground" />
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type Tab = "schedule" | "teams" | "standings";

/** One division: Pool/Bracket (by round), Teams, Standings — like Otto's division page. */
export function DivisionView({ divisionId, initialTab, initialRound }: { divisionId: number; initialTab?: string; initialRound?: number }) {
  const { view, snap } = useLive();
  const router = useRouter();
  const d = view.division(divisionId);
  const rounds = d ? view.roundsOfDivision(d.id) : [];
  // Default to the first round that still has unfinished matches.
  const firstOpen = rounds.findIndex((r) => r.stages.some((s) => snap.matches.some((m) => m.stageId === s.id && m.status !== "final")));
  const [tab, setTab] = useState<Tab>(initialTab === "teams" || initialTab === "standings" ? initialTab : "schedule");
  const [round, setRound] = useState(initialRound !== undefined && initialRound < rounds.length ? initialRound : Math.max(0, firstOpen));
  const [expanded, setExpandedRaw] = useState<boolean | null>(null);
  // Bumped on every show/hide-all so cards opened or closed by hand follow it too.
  const [nonce, setNonce] = useState(0);
  const setExpanded = (v: boolean) => {
    setExpandedRaw(v);
    setNonce((n) => n + 1);
  };

  useEffect(() => {
    const u = new URL(window.location.href);
    u.searchParams.set("tab", tab);
    if (tab === "schedule") u.searchParams.set("round", String(round));
    else u.searchParams.delete("round");
    window.history.replaceState(null, "", u);
  }, [tab, round]);

  if (!d) return <Empty>Division not found.</Empty>;
  const current = rounds[round];
  // Standings start open when there are only a few cards; otherwise collapsed.
  const cardCount = current ? current.stages.reduce((n, s) => n + (s.type === "pool" ? view.poolsOfStage(s.id).length : 1), 0) : 0;
  // Standings start collapsed; viewers open the ones they want (or all at once).
  const isExpanded = expanded ?? false;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Layers className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        {view.multi ? (
          <>
            <h1 className="sr-only">{d.name}</h1>
            <NativeSelect
              aria-label="Division"
              value={d.id}
              onChange={(e) => router.push(hrefs.division(view, Number(e.target.value)))}
              className="text-lg font-bold"
            >
              {snap.divisions.map((x) => (
                <NativeSelectOption key={x.id} value={x.id}>
                  {x.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </>
        ) : (
          <h1 className="flex-1 text-xl font-bold tracking-tight">Schedule</h1>
        )}
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
        <TabsList aria-label="Division views">
          <TabsTrigger value="schedule">Pool / Bracket</TabsTrigger>
          <TabsTrigger value="teams">Teams</TabsTrigger>
          <TabsTrigger value="standings">Standings</TabsTrigger>
        </TabsList>

        <TabsContent value="schedule" className="flex flex-col gap-3">
          {!rounds.length ? (
            <Empty>The schedule hasn’t been posted yet.</Empty>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <Segmented className="min-w-0 flex-1" size="sm" label="Rounds" value={round} onChange={setRound} options={rounds.map((r) => ({ value: r.index, label: r.label }))} />
              </div>
              <div className="-mt-1 flex justify-end gap-1">
                <Button variant="ghost" size="sm" onClick={() => setExpanded(true)} aria-pressed={isExpanded}>
                  <ChevronsUpDown /> Show all standings
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setExpanded(false)} aria-pressed={!isExpanded}>
                  <ChevronsDownUp /> Hide all standings
                </Button>
              </div>
              {current && (
                <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {current.stages.flatMap((s) =>
                    s.type === "pool"
                      ? view.poolsOfStage(s.id).map((p) => (
                          <li key={`p${p.id}`}>
                            <PoolCard key={`${p.id}-${isExpanded}-${nonce}`} view={view} poolId={p.id} expanded={isExpanded} />
                          </li>
                        ))
                      : [
                          <li key={`s${s.id}`}>
                            <StageCard key={`${s.id}-${isExpanded}-${nonce}`} view={view} stage={s} expanded={isExpanded} />
                          </li>,
                        ],
                  )}
                </ul>
              )}
            </>
          )}
        </TabsContent>
        <TabsContent value="teams">
          <DivisionTeams view={view} divisionId={d.id} />
        </TabsContent>
        <TabsContent value="standings">
          <DivisionStandings view={view} divisionId={d.id} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function StageMeta({ start, format, courts, extra }: { start: string; format: string; courts: string[]; extra: React.ReactNode }) {
  return (
    <span className="mt-1 flex flex-col gap-0.5 text-sm text-muted-foreground">
      <span className="flex items-center gap-1.5">
        <Clock className="size-3.5" /> {start} · {format}
      </span>
      <span className="flex flex-wrap items-center gap-1.5">
        {courts.length > 0 && (
          <>
            <MapPin className="size-3.5" /> {courtRange(courts)} ·{" "}
          </>
        )}
        {extra}
      </span>
    </span>
  );
}

function CardShell({
  href,
  title,
  meta,
  open,
  onOpenChange,
  toggleLabel,
  children,
}: {
  href: string;
  title: string;
  meta: React.ReactNode;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  toggleLabel: [string, string];
  children: React.ReactNode;
}) {
  return (
    <Card className="gap-0 py-0">
      <Link prefetch={false} href={href} className="flex items-start gap-2 rounded-t-xl px-4 pt-3 pb-2.5 transition-colors hover:bg-accent/60">
        <span className="min-w-0 flex-1">
          <span className="block text-lg leading-tight font-bold">{title}</span>
          {meta}
        </span>
        <ChevronRight className="mt-1 size-5 text-muted-foreground" />
      </Link>
      <Collapsible open={open} onOpenChange={onOpenChange} className="border-t px-4">
        <CollapsibleTrigger className="group flex min-h-10 items-center gap-1 text-sm font-semibold text-link">
          {open ? toggleLabel[1] : toggleLabel[0]}
          <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" />
        </CollapsibleTrigger>
        <CollapsibleContent className="pb-3">{children}</CollapsibleContent>
      </Collapsible>
    </Card>
  );
}

function PoolCard({ view, poolId, expanded }: { view: View; poolId: number; expanded: boolean }) {
  const [open, setOpen] = useState(expanded);
  const p = view.poolById.get(poolId)!;
  const ms = view.poolMatches(poolId);
  const start = view.firstStart(ms);
  return (
    <CardShell
      href={hrefs.pool(view, p.id)}
      title={p.name}
      open={open}
      onOpenChange={setOpen}
      toggleLabel={["Show standings", "Hide standings"]}
      meta={
        <StageMeta
          start={start ? `Starts ${view.when(start)}` : "Not scheduled yet"}
          format={view.formatText(p.stageId)}
          courts={view.courtsOf(ms).map((c) => c.name)}
          extra={
            <>
              {p.teamIds.length} teams · {p.completed}/{p.total} played
            </>
          }
        />
      }
    >
      <StandingsMini bleed={4} view={view} rows={p.standings} caption={`${p.name} standings`} showSplits={view.stageById.get(p.stageId)?.format.mode === "fixed_sets"} />
    </CardShell>
  );
}

const BRACKET_STATUS = { projected: "Waiting on results", set: "Seeds set", underway: "In progress", done: "Complete" } as const;

function StageCard({ view, stage, expanded }: { view: View; stage: SnapStage; expanded: boolean }) {
  const [open, setOpen] = useState(expanded);
  const ms = view.stageMatches(stage.id);
  const start = view.firstStart(ms);
  const seeds = view.snap.seeds[stage.id] ?? [];
  const count = stage.type === "swiss" ? (view.snap.swiss[stage.id]?.length ?? 0) : seeds.length;
  const status = stage.type === "bracket" ? view.bracketStatus(stage.id) : null;
  const swiss = stage.type === "swiss";
  return (
    <CardShell
      href={hrefs.stage(view, stage.id)}
      title={stage.name}
      open={open}
      onOpenChange={setOpen}
      toggleLabel={swiss ? ["Show standings", "Hide standings"] : ["Show teams", "Hide teams"]}
      meta={
        <StageMeta
          start={start ? `Starts ${view.when(start)}` : "Time TBD"}
          format={view.formatText(stage.id)}
          courts={view.courtsOf(ms).map((c) => c.name)}
          extra={
            <>
              {count} teams{swiss && ` · ${stage.rounds} rounds`}
              {status && <Badge variant={status === "projected" ? "outline" : status === "done" ? "success" : "secondary"}>{BRACKET_STATUS[status]}</Badge>}
            </>
          }
        />
      }
    >
      {swiss ? (
        <StandingsMini bleed={4} view={view} rows={view.snap.swiss[stage.id] ?? []} caption={`${stage.name} standings`} showSplits={stage.format.mode === "fixed_sets"} />
      ) : (
        <ol className="divide-y text-sm">
          {seeds.map((s) => (
            <li key={s.seed} className="flex gap-2 py-1.5">
              <span className="w-6 shrink-0 text-right font-bold text-muted-foreground tabular-nums">{s.seed}</span>
              <span className="w-24 shrink-0 truncate text-muted-foreground">{s.label}</span>
              <span className="min-w-0 flex-1 truncate font-semibold">
                {s.teamId ? (
                  <TeamLink view={view} id={s.teamId}>
                    {view.teamName(s.teamId)}
                  </TeamLink>
                ) : (
                  <span className="font-normal text-muted-foreground italic">Pending</span>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
    </CardShell>
  );
}

function DivisionTeams({ view, divisionId }: { view: View; divisionId: number }) {
  const [q, setQ] = useState("");
  const teams = view
    .teamsOfDivision(divisionId)
    .filter((t) => !q.trim() || `${t.name} ${t.club}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="flex flex-col gap-2">
      <SearchBox value={q} onChange={setQ} placeholder="Team or club name" label="Search teams" />
      {!teams.length && <Empty>No teams match.</Empty>}
      <ul className="flex flex-col gap-2">
        {teams.map((t) => (
          <li key={t.id}>
            <TeamCard view={view} teamId={t.id} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function DivisionStandings({ view, divisionId }: { view: View; divisionId: number }) {
  const rows = view.divisionStandings(divisionId);
  const anyFinal = rows.some((r) => r.finish !== null);
  if (!rows.length) return <Empty>No teams yet.</Empty>;
  return (
    <Card className="gap-2 px-4">
      <Table className="table-fixed">
        <TableCaption className="sr-only">Division standings</TableCaption>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-12 pl-0" title="Final standing">
              F.S.
            </TableHead>
            <TableHead>Team</TableHead>
            <TableHead className="w-17 text-center">Match</TableHead>
            <TableHead className="w-12 text-center">Set</TableHead>
            <TableHead className="w-15 pr-0 text-right">Pt %</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.teamId}>
              <TableCell className="pl-0 font-bold tabular-nums">
                {r.finish ? (
                  <span className={r.finish <= 3 ? "text-gold-ink" : ""}>{ordinal(r.finish)}</span>
                ) : (
                  <span className="font-normal text-muted-foreground/60" title="Pending">
                    –
                  </span>
                )}
              </TableCell>
              <TableCell className="leading-tight font-semibold break-words whitespace-normal">
                <TeamLink view={view} id={r.teamId}>
                  {view.teamName(r.teamId)}
                </TeamLink>
              </TableCell>
              <TableCell className="text-center tabular-nums">{recordText(r.record)}</TableCell>
              <TableCell className="text-center tabular-nums">
                {r.record.setsWon}-{r.record.setsLost}
              </TableCell>
              <TableCell className="pr-0 text-right tabular-nums">{pointPct(r.record)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-xs text-muted-foreground">
        Records count every finished match. F.S. = final standing; {anyFinal ? "it fills in as each bracket finishes." : "it appears when the brackets finish."}
      </p>
    </Card>
  );
}
