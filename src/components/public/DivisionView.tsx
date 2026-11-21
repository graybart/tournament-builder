"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ordinal } from "@/engine/seeding";
import type { SnapStage } from "@/lib/snapshot";
import type { View } from "@/lib/publicView";
import { useLive } from "./LiveProvider";
import { Chip, Empty, Segmented, hrefs, pointPct, recordText, shortCourt } from "./bits";
import { ChevronRight, ClockIcon, LayersIcon, SearchIcon } from "./icons";
import { StandingsMini } from "./StandingsMini";
import { TeamCard } from "./TeamsView";

/** List of divisions (multi-division events). */
export function DivisionsList() {
  const { view, snap } = useLive();
  if (!snap.divisions.length) return <Empty>No divisions yet.</Empty>;
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-xl font-bold">Divisions</h1>
      <ul className="flex flex-col gap-2">
        {snap.divisions.map((d) => {
          const teams = view.teamsOfDivision(d.id).length;
          const courts = view.courtsOf(view.snap.matches.filter((m) => view.stageById.get(m.stageId)?.divisionId === d.id));
          return (
            <li key={d.id}>
              <Link
                prefetch={false}
                href={hrefs.division(view, d.id)}
                className="flex min-h-16 items-center gap-3 rounded-xl border border-navy/12 bg-white px-4 py-3 shadow-sm hover:border-navy/40"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-navy text-sm font-black text-white">
                  {(d.code || d.name).slice(0, 3)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{d.name}</span>
                  <span className="block text-sm text-navy/70">
                    {teams} teams
                    {courts.length ? ` · ${courts.length > 3 ? `${shortCourt(courts[0]!.name)}–${shortCourt(courts.at(-1)!.name).replace("Ct ", "")}` : courts.map((c) => shortCourt(c.name)).join(", ")}` : ""}
                  </span>
                </span>
                <ChevronRight className="size-5 text-navy/50" />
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
  const [expanded, setExpanded] = useState<boolean | null>(null);

  useEffect(() => {
    const u = new URL(window.location.href);
    u.searchParams.set("tab", tab);
    if (tab === "schedule") u.searchParams.set("round", String(round));
    else u.searchParams.delete("round");
    window.history.replaceState(null, "", u);
  }, [tab, round]);

  if (!d) return <Empty>Division not found.</Empty>;
  const current = rounds[round];
  // Standings start open when there are only a few cards; otherwise start collapsed.
  const cardCount = current ? current.stages.reduce((n, s) => n + (s.type === "pool" ? view.poolsOfStage(s.id).length : 1), 0) : 0;
  const isExpanded = expanded ?? cardCount <= 4;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <LayersIcon className="size-5 text-navy/60" />
        {view.multi ? (
          <label className="min-w-0 flex-1">
            <span className="sr-only">Division</span>
            <select
              value={d.id}
              onChange={(e) => router.push(hrefs.division(view, Number(e.target.value)))}
              className="min-h-11 border-navy/20 text-lg font-bold"
            >
              {snap.divisions.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <h1 className="flex-1 text-xl font-bold">Schedule</h1>
        )}
      </div>
      {view.multi && <h1 className="sr-only">{d.name}</h1>}
      <Segmented
        label="Division views"
        value={tab}
        onChange={setTab}
        options={[
          { value: "schedule", label: "Pool / Bracket" },
          { value: "teams", label: "Teams" },
          { value: "standings", label: "Standings" },
        ]}
      />

      {tab === "schedule" &&
        (!rounds.length ? (
          <Empty>The schedule hasn’t been posted yet.</Empty>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <Segmented size="sm" label="Rounds" value={round} onChange={setRound} options={rounds.map((r) => ({ value: r.index, label: r.label }))} />
              </div>
              <button type="button" onClick={() => setExpanded(!isExpanded)} className="shrink-0 text-sm font-semibold text-darkgold underline">
                {isExpanded ? "Collapse all" : "Expand all"}
              </button>
            </div>
            {current && (
              <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {current.stages.flatMap((s) =>
                  s.type === "pool"
                    ? view.poolsOfStage(s.id).map((p) => (
                        <li key={`p${p.id}`}>
                          <PoolCard key={`${p.id}-${isExpanded}`} view={view} poolId={p.id} expanded={isExpanded} />
                        </li>
                      ))
                    : [
                        <li key={`s${s.id}`}>
                          <StageCard key={`${s.id}-${isExpanded}`} view={view} stage={s} expanded={isExpanded} />
                        </li>,
                      ],
                )}
              </ul>
            )}
          </>
        ))}

      {tab === "teams" && <DivisionTeams view={view} divisionId={d.id} />}
      {tab === "standings" && <DivisionStandings view={view} divisionId={d.id} />}
    </div>
  );
}

function CardShell({ href, title, sub, children }: { href: string; title: string; sub: React.ReactNode; children?: React.ReactNode }) {
  return (
    <article className="rounded-xl border border-navy/12 bg-white shadow-sm">
      <Link prefetch={false} href={href} className="flex items-start gap-2 rounded-t-xl px-4 pt-3 pb-2 hover:bg-navy/[0.03]">
        <span className="min-w-0 flex-1">
          <span className="block text-lg font-bold leading-tight">{title}</span>
          <span className="mt-1 flex flex-col gap-0.5 text-sm text-navy/75">{sub}</span>
        </span>
        <ChevronRight className="mt-1 size-5 text-navy/50" />
      </Link>
      {children}
    </article>
  );
}

function PoolCard({ view, poolId, expanded }: { view: View; poolId: number; expanded: boolean }) {
  const [show, setShow] = useState<boolean | null>(null);
  const p = view.poolById.get(poolId)!;
  const ms = view.poolMatches(poolId);
  const courts = view.courtsOf(ms);
  const start = view.firstStart(ms);
  const open = show ?? expanded;
  return (
    <CardShell
      href={hrefs.pool(view, p.id)}
      title={p.name}
      sub={
        <>
          <span className="flex items-center gap-1.5">
            <ClockIcon className="size-4" /> {start ? `Starts ${view.when(start)}` : "Not scheduled yet"} · {view.formatText(p.stageId)}
          </span>
          <span>
            {courts.length ? `${courts.map((c) => shortCourt(c.name)).join(", ")} · ` : ""}
            {p.teamIds.length} teams · {p.completed}/{p.total} played
          </span>
        </>
      }
    >
      <div className="border-t border-navy/10 px-4 py-1">
        <button type="button" aria-expanded={open} onClick={() => setShow(!open)} className="min-h-10 text-sm font-semibold text-darkgold">
          {open ? "Hide standings" : "Show standings"}
        </button>
        {open && (
          <div className="pb-2">
            <StandingsMini view={view} rows={p.standings} caption={`${p.name} standings`} showSplits={view.stageById.get(p.stageId)?.format.mode === "fixed_sets"} />
          </div>
        )}
      </div>
    </CardShell>
  );
}

const BRACKET_STATUS = { projected: "Projected", set: "Seeds set", underway: "In progress", done: "Complete" } as const;

function StageCard({ view, stage, expanded }: { view: View; stage: SnapStage; expanded: boolean }) {
  const [show, setShow] = useState<boolean | null>(null);
  const ms = view.stageMatches(stage.id);
  const courts = view.courtsOf(ms);
  const start = view.firstStart(ms);
  const open = show ?? expanded;
  const seeds = view.snap.seeds[stage.id] ?? [];
  const count = stage.type === "swiss" ? (view.snap.swiss[stage.id]?.length ?? 0) : seeds.length;
  const status = stage.type === "bracket" ? view.bracketStatus(stage.id) : null;
  return (
    <CardShell
      href={hrefs.stage(view, stage.id)}
      title={stage.name}
      sub={
        <>
          <span className="flex items-center gap-1.5">
            <ClockIcon className="size-4" /> {start ? `Starts ${view.when(start)}` : "Time TBD"} · {view.formatText(stage.id)}
          </span>
          <span className="flex flex-wrap items-center gap-1.5">
            {courts.length ? `${courts.map((c) => shortCourt(c.name)).join(", ")} · ` : ""}
            {count} teams
            {stage.type === "swiss" && ` · ${stage.rounds} rounds`}
            {status && <Chip tone={status === "projected" ? "warn" : status === "done" ? "final" : "plain"}>{BRACKET_STATUS[status]}</Chip>}
          </span>
        </>
      }
    >
      <div className="border-t border-navy/10 px-4 py-1">
        <button type="button" aria-expanded={open} onClick={() => setShow(!open)} className="min-h-10 text-sm font-semibold text-darkgold">
          {open ? (stage.type === "swiss" ? "Hide standings" : "Hide teams") : stage.type === "swiss" ? "Show standings" : "Show teams"}
        </button>
        {open &&
          (stage.type === "swiss" ? (
            <div className="pb-2">
              <StandingsMini view={view} rows={view.snap.swiss[stage.id] ?? []} caption={`${stage.name} standings`} showSplits={stage.format.mode === "fixed_sets"} />
            </div>
          ) : (
            <ol className="pb-2 text-sm">
              {seeds.map((s) => (
                <li key={s.seed} className="flex gap-2 border-b border-navy/8 py-1.5 last:border-0">
                  <span className="w-6 shrink-0 text-right font-bold tabular-nums text-navy/60">{s.seed}</span>
                  <span className="w-24 shrink-0 truncate text-navy/70">{s.label}</span>
                  <span className="min-w-0 flex-1 truncate font-semibold">
                    {s.teamId ? (
                      <Link prefetch={false} href={hrefs.team(view, s.teamId)} className="underline-offset-2 hover:underline">
                        {view.teamName(s.teamId)}
                      </Link>
                    ) : (
                      <span className="font-normal italic text-navy/55">Pending</span>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          ))}
      </div>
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
      <label className="relative block">
        <span className="sr-only">Search teams</span>
        <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-navy/45" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Team or club name" className="rounded-full border-navy/20 pl-10" />
      </label>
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
    <div className="rounded-xl border border-navy/12 bg-white p-3 shadow-sm">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">Division standings</caption>
        <thead>
          <tr className="border-b border-navy/15 text-left text-xs uppercase tracking-wide text-navy/60">
            <th scope="col" className="w-12 py-1.5 font-semibold" title="Final standing">
              F.S.
            </th>
            <th scope="col" className="py-1.5 font-semibold">
              Team
            </th>
            <th scope="col" className="px-1 py-1.5 text-center font-semibold">
              Match
            </th>
            <th scope="col" className="px-1 py-1.5 text-center font-semibold">
              Set
            </th>
            <th scope="col" className="py-1.5 pl-1 text-right font-semibold">
              Pt %
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.teamId} className="border-b border-navy/8 last:border-0">
              <td className="py-2 pr-2 font-bold tabular-nums">{r.finish ? ordinal(r.finish) : <span className="font-normal text-navy/40" title="Pending">–</span>}</td>
              <th scope="row" className="py-2 pr-1 text-left leading-tight font-semibold break-words">
                <Link prefetch={false} href={hrefs.team(view, r.teamId)} className="underline-offset-2 hover:underline">
                  {view.teamName(r.teamId)}
                </Link>
              </th>
              <td className="px-1 py-2 text-center tabular-nums">{recordText(r.record)}</td>
              <td className="px-1 py-2 text-center tabular-nums">
                {r.record.setsWon}-{r.record.setsLost}
              </td>
              <td className="py-2 pl-1 text-right tabular-nums">{pointPct(r.record)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-navy/65">
        Records count every finished match. F.S. = final standing; {anyFinal ? "it fills in as each bracket finishes." : "it appears when the brackets finish."}
      </p>
    </div>
  );
}
