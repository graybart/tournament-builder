// View helpers for the public site, computed from a Snapshot. Pure and client-safe.
import { estimateSchedule, stageGraph, type Estimate } from "@/engine/queue";
import { roundName } from "@/engine/bracket";
import { matchResult } from "@/engine/score";
import { ordinal } from "@/engine/seeding";
import type { SlotSource } from "@/engine/types";
import { toDate, type Snapshot, type SnapMatch, type SnapStage } from "./snapshot";

export const UPDATED_WINDOW_MS = 15 * 60_000;

export class View {
  readonly teamById: Map<number, Snapshot["teams"][number]>;
  readonly stageById: Map<number, SnapStage>;
  readonly matchById: Map<number, SnapMatch>;
  readonly poolById: Map<number, Snapshot["pools"][number]>;
  readonly courtById: Map<number, Snapshot["courts"][number]>;
  readonly times: Map<number, Estimate>;
  /** Stages whose times can't be estimated yet because an earlier Swiss stage isn't fully paired. */
  readonly timesUnknown: Set<number>;

  constructor(
    readonly snap: Snapshot,
    readonly now: Date,
  ) {
    this.teamById = new Map(snap.teams.map((t) => [t.id, t]));
    this.stageById = new Map(snap.stages.map((s) => [s.id, s]));
    this.matchById = new Map(snap.matches.map((m) => [m.id, m]));
    this.poolById = new Map(snap.pools.map((p) => [p.id, p]));
    this.courtById = new Map(snap.courts.map((c) => [c.id, c]));
    this.times = estimateTimes(snap, now);
    const { ancestors } = stageGraph(snap.stages.map((s) => ({ id: s.id, sourceStageId: s.sourceStageId })));
    const pendingSwiss = new Set(
      snap.stages
        .filter((s) => s.type === "swiss" && Math.max(0, ...snap.matches.filter((m) => m.stageId === s.id).map((m) => m.round)) < (s.rounds ?? 0))
        .map((s) => s.id),
    );
    this.timesUnknown = new Set(snap.stages.filter((s) => (ancestors.get(s.id) ?? []).some((a) => pendingSwiss.has(a))).map((s) => s.id));
  }

  get tz() {
    return this.snap.tournament.timezone;
  }

  teamName(id: number | null) {
    return id ? (this.teamById.get(id)?.name ?? "?") : "TBD";
  }

  courtName(id: number | null) {
    return id ? (this.courtById.get(id)?.name ?? "Court ?") : "Court TBD";
  }

  /** Best known start: actual for started matches, live estimate otherwise. */
  startOf(m: SnapMatch): Date | null {
    if (!m.start && this.timesUnknown.has(m.stageId)) return null;
    return toDate(m.start) ?? this.times.get(m.id)?.start ?? toDate(m.est);
  }

  isEstimate(m: SnapMatch) {
    return m.status === "scheduled";
  }

  isUpdated(m: SnapMatch) {
    const c = toDate(m.changedAt);
    return !!c && this.now.getTime() - c.getTime() < UPDATED_WINDOW_MS;
  }

  /** "Pool A", "Gold · Quarterfinals", "Swiss · Round 2". */
  label(m: SnapMatch): string {
    const s = this.stageById.get(m.stageId);
    if (!s) return "";
    if (m.poolId) return this.poolById.get(m.poolId)?.name ?? s.name;
    if (s.type === "swiss") return `${s.name} · Round ${m.round}`;
    return `${s.name} · ${this.roundLabel(m)}`;
  }

  roundLabel(m: SnapMatch): string {
    const total = Math.max(...this.snap.matches.filter((x) => x.stageId === m.stageId).map((x) => x.round));
    return roundName(m.round, total, isThirdPlace(m, total));
  }

  /** Team name, or what the slot is waiting on ("1st Pool A", "Winner of M31"). */
  slotName(m: SnapMatch, side: "a" | "b"): { name: string; placeholder: boolean } {
    const id = side === "a" ? m.a : m.b;
    if (id) return { name: this.teamName(id), placeholder: false };
    return { name: this.sourceLabel(m.stageId, side === "a" ? m.aSrc : m.bSrc), placeholder: true };
  }

  sourceLabel(stageId: number, src: SlotSource | null): string {
    if (!src) return "TBD";
    if (src.kind === "seed") {
      const s = this.snap.seeds[stageId]?.find((x) => x.seed === src.seed);
      return s?.label ? `${s.label}` : `Seed ${src.seed}`;
    }
    if (src.kind === "winner" || src.kind === "loser") {
      const f = this.matchById.get(src.matchId);
      return `${src.kind === "winner" ? "Winner" : "Loser"} of M${f?.number ?? "?"}`;
    }
    return "TBD";
  }

  /** Result from one team's point of view, e.g. "W 2–0", "L 1–2", "Split 1–1". */
  resultFor(m: SnapMatch, teamId: number): string | null {
    if (!m.sets.length) return null;
    const s = this.stageById.get(m.stageId);
    if (!s) return null;
    const r = matchResult(m.sets, s.format);
    const mine = m.a === teamId ? r.setsA : r.setsB;
    const theirs = m.a === teamId ? r.setsB : r.setsA;
    if (m.status !== "final") return `${mine}–${theirs}`;
    if (!r.winner) return `Split ${mine}–${theirs}`;
    const won = (r.winner === "A") === (m.a === teamId);
    return `${won ? "W" : "L"} ${mine}–${theirs}`;
  }

  /** Set scores from one team's point of view: "25–20, 18–25". */
  setsFor(m: SnapMatch, teamId: number | null): string {
    const flip = teamId !== null && m.b === teamId;
    return m.sets.map((s) => (flip ? `${s.b}–${s.a}` : `${s.a}–${s.b}`)).join(", ");
  }

  sorted(list: SnapMatch[]): SnapMatch[] {
    const order = new Map(this.snap.courts.map((c, i) => [c.id, i]));
    return list
      .slice()
      .sort(
        (x, y) =>
          (this.startOf(x)?.getTime() ?? Infinity) - (this.startOf(y)?.getTime() ?? Infinity) ||
          (order.get(x.courtId ?? -1) ?? 99) - (order.get(y.courtId ?? -1) ?? 99) ||
          x.number - y.number,
      );
  }

  /** Every match a team plays or works, in time order. */
  teamDuties(teamId: number): { m: SnapMatch; role: "play" | "work" }[] {
    const out = this.snap.matches
      .filter((m) => m.a === teamId || m.b === teamId || m.work === teamId)
      .map((m) => ({ m, role: (m.work === teamId && m.a !== teamId && m.b !== teamId ? "work" : "play") as "play" | "work" }));
    const order = this.sorted(out.map((x) => x.m));
    return order.map((m) => out.find((x) => x.m === m)!);
  }

  poolOfTeam(teamId: number) {
    return this.snap.pools.find((p) => p.teamIds.includes(teamId)) ?? null;
  }

  /** Bracket status for banners: projected (seeds still moving), set, underway, or done. */
  bracketStatus(stageId: number): "projected" | "set" | "underway" | "done" {
    const ms = this.snap.matches.filter((m) => m.stageId === stageId);
    if (ms.length && ms.every((m) => m.status === "final")) return "done";
    if (ms.some((m) => m.status !== "scheduled" || m.sets.length)) return "underway";
    const src = this.stageById.get(stageId)?.sourceStageId;
    const srcMatches = this.snap.matches.filter((m) => m.stageId === src);
    const srcDone = srcMatches.length > 0 && srcMatches.every((m) => m.status === "final");
    return srcDone ? "set" : "projected";
  }

  /**
   * A team's bracket path for one bracket: matches they're in, plus the next match they'd play
   * if they win their current one (which isn't filled in yet).
   */
  bracketPath(teamId: number, stageId: number): { matches: SnapMatch[]; ifWin: SnapMatch | null; seed: number | null } {
    const ms = this.snap.matches.filter((m) => m.stageId === stageId);
    const mine = ms.filter((m) => m.a === teamId || m.b === teamId).sort((x, y) => x.round - y.round);
    const seed = this.snap.seeds[stageId]?.find((s) => s.teamId === teamId)?.seed ?? null;
    const current = mine.find((m) => m.status !== "final") ?? null;
    let ifWin: SnapMatch | null = null;
    if (current) {
      ifWin = ms.find((m) => [m.aSrc, m.bSrc].some((s) => s?.kind === "winner" && s.matchId === current.id)) ?? null;
    }
    return { matches: mine, ifWin, seed };
  }

  /** Brackets a team is (or is projected to be) in. */
  bracketsOfTeam(teamId: number): SnapStage[] {
    return this.snap.stages.filter(
      (s) =>
        s.type === "bracket" &&
        (this.snap.seeds[s.id]?.some((x) => x.teamId === teamId) ||
          this.snap.matches.some((m) => m.stageId === s.id && (m.a === teamId || m.b === teamId))),
    );
  }

  courtQueue(courtId: number): SnapMatch[] {
    return this.snap.matches.filter((m) => m.courtId === courtId).sort((x, y) => (x.queue ?? 0) - (y.queue ?? 0));
  }

  /** What's on a court now and what's next. */
  nowAndNext(courtId: number): { now: SnapMatch | null; next: SnapMatch | null; remaining: number } {
    const q = this.courtQueue(courtId).filter((m) => m.status !== "final");
    const live = q.find((m) => m.status === "live") ?? null;
    const now = live ?? q[0] ?? null;
    const next = q.find((m) => m !== now) ?? null;
    return { now, next, remaining: q.length };
  }

  live(): SnapMatch[] {
    return this.sorted(this.snap.matches.filter((m) => m.status === "live"));
  }

  recentlyUpdated(): SnapMatch[] {
    return this.snap.matches
      .filter((m) => this.isUpdated(m))
      .sort((x, y) => (toDate(y.changedAt)?.getTime() ?? 0) - (toDate(x.changedAt)?.getTime() ?? 0));
  }

  placeText(teamId: number): string | null {
    const p = this.poolOfTeam(teamId);
    const row = p?.standings.find((r) => r.teamId === teamId);
    return p && row ? `${ordinal(row.rank)} in ${p.name}` : null;
  }
}

export function isThirdPlace(m: Pick<SnapMatch, "round" | "aSrc" | "bSrc">, totalRounds: number) {
  return m.round === totalRounds && m.aSrc?.kind === "loser" && m.bSrc?.kind === "loser";
}

/** Re-estimate start times with the current time, so running-late courts show later times. */
export function estimateTimes(snap: Snapshot, now: Date): Map<number, Estimate> {
  const { ancestors } = stageGraph(snap.stages.map((s) => ({ id: s.id, sourceStageId: s.sourceStageId })));
  const stageStart = new Map(snap.stages.map((s) => [s.id, toDate(s.startsAt)]));
  return estimateSchedule(
    snap.matches.map((m) => ({
      id: m.id,
      status: m.status,
      actualStart: toDate(m.start),
      actualEnd: toDate(m.end),
      notBefore: toDate(m.notBefore),
      stageStart: stageStart.get(m.stageId) ?? null,
      courtId: m.courtId,
      queueOrder: m.queue,
      stageId: m.stageId,
      feeders: [m.aSrc, m.bSrc]
        .filter((s): s is Extract<SlotSource, { kind: "winner" | "loser" }> => !!s && (s.kind === "winner" || s.kind === "loser"))
        .map((s) => s.matchId),
    })),
    snap.tournament.minutesPerMatch,
    now,
    ancestors,
  );
}
