// View helpers for the public site, computed from a Snapshot. Pure and client-safe.
import { describeStageFormat } from "./formats";
import { estimateSchedule, stageGraph, type Estimate } from "@/engine/queue";
import { roundName } from "@/engine/bracket";
import { matchResult } from "@/engine/score";
import { ordinal } from "@/engine/seeding";
import type { MatchFormat, SlotSource } from "@/engine/types";
import { formatDayTime, formatTime } from "./time";
import { toDate, type Snapshot, type SnapMatch, type SnapPool, type SnapStage } from "./snapshot";

/** A team's record across final matches. */
export interface TeamRecord {
  wins: number;
  losses: number;
  splits: number;
  setsWon: number;
  setsLost: number;
  pointsFor: number;
  pointsAgainst: number;
}

/** Where finishing in a given place of a pool leads. */
export interface PlaceFuture {
  place: number;
  /** "Gold", "Silver", "Swiss", or null when the team is done. */
  stage: SnapStage | null;
  /** The first match that place plays, when the line is fixed. */
  match: SnapMatch | null;
  /** Opponent text for that match ("2nd Pool C", "Winner of M31", a team). */
  opponent: string | null;
  /** Short explanation ("as one of the best 3rd-place teams", "seeded by record"). */
  note: string | null;
}

/** One "round" of a division: stages at the same depth (pool play, then brackets…). */
export interface DivisionRound {
  index: number;
  label: string;
  stages: SnapStage[];
}

export interface DivisionStandingRow {
  teamId: number;
  /** Final standing once the team's last stage is done; null while pending. */
  finish: number | null;
  record: TeamRecord;
}

export const UPDATED_WINDOW_MS = 15 * 60_000;

/** A match's winner or loser moving on to another stage. */
export interface MatchExit {
  result: "winner" | "loser";
  stage: SnapStage;
  /** Line in that stage. */
  seed: number;
  /** The match that line plays first, once scheduled. */
  match: SnapMatch | null;
}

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
        .filter((s) => s.type === "swiss" && Math.max(0, ...snap.matches.filter((m) => m.stageId === s.id && !m.ph).map((m) => m.round)) < (s.rounds ?? 0))
        .map((s) => s.id),
    );
    this.timesUnknown = new Set(snap.stages.filter((s) => (ancestors.get(s.id) ?? []).some((a) => pendingSwiss.has(a))).map((s) => s.id));
  }

  get tz() {
    return this.snap.tournament.timezone;
  }

  teamName(id: number | null) {
    return id ? (this.teamById.get(id)?.name ?? "?") : "Not set";
  }

  courtName(id: number | null) {
    return id ? (this.courtById.get(id)?.name ?? "Court ?") : "Court TBD";
  }

  /** Best known start: actual for started matches, live estimate otherwise. */
  startOf(m: SnapMatch): Date | null {
    // After an unfinished Swiss, times are only known for matches the organizer gave a start time.
    if (!m.start && !m.notBefore && this.timesUnknown.has(m.stageId)) return null;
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
    if (s.type === "swiss") return `${s.name} · Round ${m.round}${m.tag ? ` · ${m.tag}` : ""}`;
    return `${s.name} · ${this.roundLabel(m)}${m.tag ? ` · ${m.tag}` : ""}`;
  }

  roundLabel(m: SnapMatch): string {
    const own = this.snap.matches.filter((x) => x.stageId === m.stageId);
    const total = Math.max(...own.map((x) => x.round));
    // A bracket cut short (e.g. a play-in that only plays its first round) has no final.
    const full = Math.ceil(Math.log2(Math.max(2, own.filter((x) => x.round === 1).length * 2)));
    if (full > total) return `Round ${m.round}`;
    return roundName(m.round, total, isThirdPlace(m, total));
  }

  /** Team name, or what the slot is waiting on ("1st Pool A", "Winner of M31"). */
  slotName(m: SnapMatch, side: "a" | "b"): { name: string; placeholder: boolean } {
    const id = side === "a" ? m.a : m.b;
    if (id) return { name: this.teamName(id), placeholder: false };
    const own = side === "a" ? m.aLabel : m.bLabel;
    return { name: own || this.sourceLabel(m.stageId, side === "a" ? m.aSrc : m.bSrc), placeholder: true };
  }

  /** Work team name, or what it waits on ("Loser of M12"); null when there's no work slot. */
  workName(m: SnapMatch): { name: string; placeholder: boolean } | null {
    if (m.work) return { name: this.teamName(m.work), placeholder: false };
    return m.workLabel ? { name: m.workLabel, placeholder: true } : null;
  }

  sourceLabel(stageId: number, src: SlotSource | null): string {
    if (!src) return "Not set";
    if (src.kind === "seed") {
      const s = this.snap.seeds[stageId]?.find((x) => x.seed === src.seed);
      return s?.label ? `${s.label}` : `Seed ${src.seed}`;
    }
    if (src.kind === "winner" || src.kind === "loser") {
      const f = this.matchById.get(src.matchId);
      return `${src.kind === "winner" ? "Winner" : "Loser"} of M${f?.number ?? "?"}`;
    }
    return "Not set";
  }

  /** Result from one team's point of view, e.g. "W 2–0", "L 1–2", "Split 1–1". */
  resultFor(m: SnapMatch, teamId: number): string | null {
    if (!m.sets.length) return null;
    const s = this.stageById.get(m.stageId);
    if (!s) return null;
    const r = matchResult(m.sets, m.fmt ?? s.format);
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
    const own = this.snap.matches.filter((m) => m.courtId === courtId);
    const q = own.filter((m) => !m.ph).sort((x, y) => (x.queue ?? 0) - (y.queue ?? 0));
    // Undrawn Swiss matches slot in by their planned time.
    for (const ph of own.filter((m) => m.ph).sort((x, y) => x.number - y.number)) {
      const t = this.startOf(ph)?.getTime() ?? Infinity;
      const i = q.findIndex((m) => !m.ph && (this.startOf(m)?.getTime() ?? Infinity) > t);
      q.splice(i < 0 ? q.length : i, 0, ph);
    }
    return q;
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

  // ---------- divisions ----------

  get multi() {
    return this.snap.tournament.multiDivision && this.snap.divisions.length > 1;
  }

  division(id: number | null | undefined) {
    return this.snap.divisions.find((d) => d.id === id) ?? null;
  }

  divisionCode(id: number | null | undefined) {
    const d = this.division(id);
    return d ? d.code || d.name : "";
  }

  divisionOfTeam(teamId: number) {
    return this.division(this.teamById.get(teamId)?.divisionId);
  }

  divisionOfMatch(m: SnapMatch) {
    return this.division(this.stageById.get(m.stageId)?.divisionId);
  }

  teamsOfDivision(divisionId: number) {
    return this.snap.teams.filter((t) => t.divisionId === divisionId);
  }

  stagesOfDivision(divisionId: number) {
    return this.snap.stages.filter((s) => s.divisionId === divisionId).sort((a, b) => a.order - b.order || a.id - b.id);
  }

  poolsOfStage(stageId: number): SnapPool[] {
    return this.snap.pools.filter((p) => p.stageId === stageId);
  }

  /** Pool play, then whatever it feeds (Swiss or brackets), then brackets fed by Swiss. */
  roundsOfDivision(divisionId: number): DivisionRound[] {
    const stages = this.stagesOfDivision(divisionId);
    const { level } = stageGraph(this.snap.stages.map((s) => ({ id: s.id, sourceStageId: s.sourceStageId })));
    const byLevel = new Map<number, SnapStage[]>();
    for (const s of stages) {
      const l = level.get(s.id) ?? 0;
      byLevel.set(l, [...(byLevel.get(l) ?? []), s]);
    }
    return [...byLevel.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, list], i) => {
        const kind = list.every((s) => s.type === "pool")
          ? "Pools"
          : list.every((s) => s.type === "swiss")
            ? "Swiss"
            : list.every((s) => s.type !== "bracket")
              ? "Pools & Swiss"
              : "Brackets";
        const start = this.firstStart(this.snap.matches.filter((m) => list.some((s) => s.id === m.stageId)));
        const day = start && this.multiDay ? `, ${new Intl.DateTimeFormat("en-US", { timeZone: this.tz, weekday: "short" }).format(start)}` : "";
        return { index: i, label: `R${i + 1} ${kind}${day}`, stages: list };
      });
  }

  get multiDay() {
    return this.snap.tournament.startDate !== this.snap.tournament.endDate;
  }

  /** "Sat 2:30 PM" on multi-day events, "2:30 PM" otherwise. */
  when(d: Date | null): string {
    if (!d) return "TBD";
    return this.multiDay ? formatDayTime(d, this.tz) : formatTime(d, this.tz);
  }

  firstStart(list: SnapMatch[]): Date | null {
    let best: Date | null = null;
    for (const m of list) {
      const d = this.startOf(m);
      if (d && (!best || d < best)) best = d;
    }
    return best;
  }

  /** Courts a set of matches is on, in court order. */
  courtsOf(list: SnapMatch[]) {
    const ids = new Set(list.map((m) => m.courtId).filter((c): c is number => c !== null));
    return this.snap.courts.filter((c) => ids.has(c.id));
  }

  poolMatches(poolId: number) {
    return this.sorted(this.snap.matches.filter((m) => m.poolId === poolId));
  }

  stageMatches(stageId: number) {
    return this.sorted(this.snap.matches.filter((m) => m.stageId === stageId));
  }

  /** End of a match: actual end, else start + the usual match length. */
  endOf(m: SnapMatch): Date | null {
    const e = toDate(m.end);
    if (e) return e;
    const s = this.startOf(m);
    return s ? new Date(s.getTime() + (m.min ?? this.snap.tournament.minutesPerMatch) * 60_000) : null;
  }

  streamOf(m: SnapMatch): string | null {
    return m.stream || (m.courtId ? (this.courtById.get(m.courtId)?.stream ?? null) : null) || null;
  }

  formatText(stageId: number): string {
    const st = this.stageById.get(stageId);
    const f = st?.format;
    if (!f) return "";
    const short = (x: MatchFormat) => {
      const pts = [...new Set(x.targets.slice(0, x.sets))].join("/");
      return x.mode === "best_of" ? (x.sets === 1 ? `1 set to ${x.targets[0] ?? 25}` : `Best of ${x.sets} (${pts})`) : `${x.sets} set${x.sets > 1 ? "s" : ""} to ${pts}`;
    };
    // Rounds whose matches use their own scoring (e.g. single-set quarterfinals).
    const own = this.snap.matches.filter((m) => m.stageId === stageId);
    const rounds = [...new Set(own.map((m) => m.round))].sort((a, b) => a - b).map((r) => {
      const ms = own.filter((m) => m.round === r);
      const name = st.type === "bracket" ? this.roundLabel(ms[0]!).replace("Quarterfinals", "QF").replace("Semifinals", "SF") : `R${r}`;
      return { name, format: ms.find((m) => m.fmt)?.fmt ?? null };
    });
    return describeStageFormat(f, rounds, short);
  }

  // ---------- records ----------

  recordOf(teamId: number, matchesIn?: SnapMatch[]): TeamRecord {
    const r: TeamRecord = { wins: 0, losses: 0, splits: 0, setsWon: 0, setsLost: 0, pointsFor: 0, pointsAgainst: 0 };
    for (const m of matchesIn ?? this.snap.matches) {
      if (m.status !== "final" || (m.a !== teamId && m.b !== teamId) || !m.sets.length) continue;
      const stage = this.stageById.get(m.stageId);
      if (!stage) continue;
      const res = matchResult(m.sets, m.fmt ?? stage.format);
      const isA = m.a === teamId;
      r.setsWon += isA ? res.setsA : res.setsB;
      r.setsLost += isA ? res.setsB : res.setsA;
      for (const x of m.sets) {
        r.pointsFor += isA ? x.a : x.b;
        r.pointsAgainst += isA ? x.b : x.a;
      }
      if (!res.winner) r.splits++;
      else if ((res.winner === "A") === isA) r.wins++;
      else r.losses++;
    }
    return r;
  }

  /** Next match a team plays and next match it works (not yet final). */
  nextDuties(teamId: number): { play: SnapMatch | null; work: SnapMatch | null } {
    const open = this.teamDuties(teamId).filter((d) => d.m.status !== "final");
    return { play: open.find((d) => d.role === "play")?.m ?? null, work: open.find((d) => d.role === "work")?.m ?? null };
  }

  // ---------- futures ----------

  /**
   * What each finishing place of a pool leads to. Looks at every later stage of the division, not
   * just the ones seeded straight from pool play: a play-in can take pool places as cross-pool picks
   * ("Best pool winner") while its other lines come from the Swiss.
   */
  placeFutures(poolId: number): PlaceFuture[] {
    const pool = this.poolById.get(poolId);
    if (!pool) return [];
    const poolStage = this.stageById.get(pool.stageId);
    const poolCount = this.poolsOfStage(pool.stageId).length;
    const later = this.snap.stages
      .filter((s) => s.id !== pool.stageId && s.divisionId === poolStage?.divisionId && s.type !== "pool")
      .sort((a, b) => a.order - b.order || a.id - b.id);
    const out: PlaceFuture[] = [];
    for (let place = 1; place <= pool.teamIds.length; place++) {
      let f: PlaceFuture = { place, stage: null, match: null, opponent: null, note: null };
      for (const s of later) {
        const fromPools = s.sourceStageId === pool.stageId;
        if (s.type === "swiss") {
          if (!fromPools) continue;
          f = { place, stage: s, match: null, opponent: null, note: "Swiss rounds" };
          break;
        }
        const seeds = this.snap.seeds[s.id] ?? [];
        const fixed = seeds.find((x) => x.slot?.kind === "place" && x.slot.poolId === poolId && x.slot.place === place);
        if (fixed) {
          const m = this.matchOfSeed(s.id, fixed.seed);
          f = { place, stage: s, match: m, opponent: m ? this.opponentOfSeed(m, fixed.seed) : null, note: null };
          break;
        }
        // Cross-pool picks for this place ("Best pool winner", "2nd-best 2nd-place team").
        const picks = seeds.filter((x) => x.slot?.kind === "bestOf" && x.slot.place === place && (x.slot.stageId ?? s.sourceStageId) === pool.stageId);
        if (picks.length) {
          const ms = picks.map((x) => this.matchOfSeed(s.id, x.seed)).filter((m): m is SnapMatch => !!m);
          const where = ms.length ? `M${ms.map((m) => m.number).join(" or M")}, ` : "";
          if (picks.length >= poolCount) {
            // Every pool's team in this place gets a line; only which line depends on record.
            f = { place, stage: s, match: null, opponent: null, note: `${where}by record vs. the other ${ordinal(place)}-place teams` };
            break;
          }
          f = { place, stage: s, match: null, opponent: null, note: `${where}if among the best ${picks.length} ${ordinal(place)}-place teams` };
          break;
        }
        const e = s.entry;
        if (!fromPools || !e) continue;
        if (s.seeding !== "fixed" && place >= e.from && place <= e.to) {
          f = { place, stage: s, match: null, opponent: null, note: "seeded by record across pools" };
          break;
        }
        if (e.bestOfNext && place === e.to + 1) {
          f = { place, stage: s, match: null, opponent: null, note: `if among the best ${e.bestOfNext} ${ordinal(place)}-place teams` };
          break;
        }
      }
      out.push(f);
    }
    return out;
  }

  /** First match a seed line plays in a bracket. */
  matchOfSeed(stageId: number, seed: number): SnapMatch | null {
    return (
      this.snap.matches
        .filter((m) => m.stageId === stageId)
        .sort((a, b) => a.round - b.round)
        .find((m) => [m.aSrc, m.bSrc].some((x) => x?.kind === "seed" && x.seed === seed)) ?? null
    );
  }

  private exitIndex: Map<number, MatchExit[]> | null = null;

  /**
   * Where a match's winner and loser go when that's another stage (a play-in feeding Silver and
   * Bronze). Moves within the same bracket aren't included; the tree shows those.
   */
  exitsOf(matchId: number): MatchExit[] {
    if (!this.exitIndex) {
      const idx = new Map<number, MatchExit[]>();
      for (const [sid, seeds] of Object.entries(this.snap.seeds)) {
        const stage = this.stageById.get(Number(sid));
        if (!stage) continue;
        for (const x of seeds) {
          if (x.slot?.kind !== "result") continue;
          const from = this.matchById.get(x.slot.matchId);
          if (!from || from.stageId === stage.id) continue;
          const list = idx.get(from.id) ?? [];
          list.push({ result: x.slot.result, stage, seed: x.seed, match: this.matchOfSeed(stage.id, x.seed) });
          idx.set(from.id, list);
        }
      }
      for (const list of idx.values()) list.sort((a, b) => (a.result === b.result ? 0 : a.result === "winner" ? -1 : 1));
      this.exitIndex = idx;
    }
    return this.exitIndex.get(matchId) ?? [];
  }

  /** For a stage's header: how many winners and losers go to each later stage. */
  stageExits(stageId: number): { result: "winner" | "loser"; stage: SnapStage; count: number }[] {
    const out = new Map<string, { result: "winner" | "loser"; stage: SnapStage; count: number }>();
    for (const m of this.snap.matches) {
      if (m.stageId !== stageId) continue;
      for (const e of this.exitsOf(m.id)) {
        const k = `${e.result}:${e.stage.id}`;
        const cur = out.get(k) ?? { result: e.result, stage: e.stage, count: 0 };
        cur.count++;
        out.set(k, cur);
      }
    }
    return [...out.values()].sort((a, b) => (a.result === b.result ? a.stage.order - b.stage.order : a.result === "winner" ? -1 : 1));
  }

  private opponentOfSeed(m: SnapMatch, seed: number): string {
    const side = m.aSrc?.kind === "seed" && m.aSrc.seed === seed ? "b" : "a";
    return this.slotName(m, side).name;
  }

  // ---------- final standings ----------

  /** Finishing places within one bracket once it's complete (ties share a place). */
  bracketFinish(stageId: number): Map<number, number> | null {
    const ms = this.snap.matches.filter((m) => m.stageId === stageId);
    const s = this.stageById.get(stageId);
    if (!s || !ms.length || ms.some((m) => m.status !== "final")) return null;
    const total = Math.max(...ms.map((m) => m.round));
    const out = new Map<number, number>();
    const winnerOf = (m: SnapMatch) => {
      const r = matchResult(m.sets, m.fmt ?? s.format);
      return r.winner === "A" ? m.a : r.winner === "B" ? m.b : null;
    };
    const third = ms.find((m) => isThirdPlace(m, total));
    for (const m of ms) {
      if (!m.a || !m.b) continue;
      const w = winnerOf(m);
      const l = w === m.a ? m.b : m.a;
      if (m === third) {
        if (w) out.set(w, 3);
        out.set(l, 4);
      } else if (m.round === total) {
        if (w) out.set(w, 1);
        out.set(l, 2);
      } else if (!(third && m.round === total - 1)) {
        out.set(l, 2 ** (total - m.round) + 1);
      }
    }
    // Teams in the bracket who never played (none in practice) keep no place.
    return out;
  }

  /** Division standings: final place once brackets are done, plus each team's overall record. */
  divisionStandings(divisionId: number): DivisionStandingRow[] {
    const teams = this.teamsOfDivision(divisionId);
    const finish = new Map<number, number>();
    let offset = 0;
    const brackets = this.stagesOfDivision(divisionId).filter((s) => s.type === "bracket");
    for (const b of brackets) {
      const size = this.snap.seeds[b.id]?.length ?? 0;
      const f = this.bracketFinish(b.id);
      if (f) for (const [t, p] of f) if (!finish.has(t)) finish.set(t, p + offset);
      offset += size;
    }
    const rows = teams.map((t) => ({ teamId: t.id, finish: finish.get(t.id) ?? null, record: this.recordOf(t.id) }));
    const pct = (r: TeamRecord) => (r.wins + r.losses + r.splits ? (r.wins + r.splits / 2) / (r.wins + r.losses + r.splits) : 0);
    const ptPct = (r: TeamRecord) => (r.pointsFor + r.pointsAgainst ? r.pointsFor / (r.pointsFor + r.pointsAgainst) : 0);
    return rows.sort(
      (a, b) =>
        (a.finish ?? 1e9) - (b.finish ?? 1e9) ||
        pct(b.record) - pct(a.record) ||
        b.record.setsWon - b.record.setsLost - (a.record.setsWon - a.record.setsLost) ||
        ptPct(b.record) - ptPct(a.record) ||
        this.teamName(a.teamId).localeCompare(this.teamName(b.teamId)),
    );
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
    snap.matches.filter((m) => !m.ph).map((m) => ({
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
      minutes: m.min ?? null,
    })),
    snap.tournament.minutesPerMatch,
    now,
    ancestors,
  );
}
