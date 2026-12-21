// Live scoring from the USB scoreboard hub: store console scores per court, attach them to the
// match on that court, work out sets, and raise alerts for the director.
// Takes a transaction; no "server-only" so tests can use it.
import { and, asc, eq, inArray, isNull, lt, ne, notInArray, or, sql } from "drizzle-orm";
import type { Tx } from "./client";
import { courtAlerts, courtBoards, courtScoreEvents, courts, divisions, matches, stages, tournaments } from "./schema";
import { saveScore } from "./scores";
import { inferSets, type ConsoleScore, type Derived } from "@/engine/setInference";
import { formatSets } from "@/engine/score";
import type { MatchFormat, SetScore } from "@/engine/types";
import type { PostedMsg } from "@/lib/hub/protocol";
import type { BoardState } from "@/lib/board";

export const HUB_ACTOR = "Scoreboard hub";

type Board = typeof courtBoards.$inferSelect;
type MatchRow = typeof matches.$inferSelect;

const EMPTY_STATE: BoardState = { left: 0, right: 0 };

/** The court's board row, created on first use. Locked for the rest of the transaction. */
async function boardFor(tx: Tx, tournamentId: number, courtId: number): Promise<Board> {
  await tx.insert(courtBoards).values({ courtId, tournamentId, state: EMPTY_STATE }).onConflictDoNothing();
  const [b] = await tx.select().from(courtBoards).where(eq(courtBoards.courtId, courtId)).for("update");
  return b!;
}

/** Matches on a court, in court order, with the format each is played to. */
async function courtMatches(tx: Tx, courtId: number) {
  const rows = await tx
    .select({ m: matches, stageFormat: stages.matchFormat })
    .from(matches)
    .innerJoin(stages, eq(stages.id, matches.stageId))
    .where(eq(matches.courtId, courtId))
    .orderBy(asc(matches.queueOrder), asc(matches.number));
  return rows.map((r) => ({ ...r.m, format: (r.m.matchFormat ?? r.stageFormat) as MatchFormat }));
}

async function matchWithFormat(tx: Tx, matchId: number) {
  const [r] = await tx
    .select({ m: matches, stageFormat: stages.matchFormat, tournamentId: divisions.tournamentId })
    .from(matches)
    .innerJoin(stages, eq(stages.id, matches.stageId))
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .where(eq(matches.id, matchId));
  return r ? { ...r.m, format: (r.m.matchFormat ?? r.stageFormat) as MatchFormat, tournamentId: r.tournamentId } : null;
}

async function eventsOf(tx: Tx, courtId: number, matchId: number | null) {
  return tx
    .select()
    .from(courtScoreEvents)
    .where(and(eq(courtScoreEvents.courtId, courtId), matchId === null ? isNull(courtScoreEvents.matchId) : eq(courtScoreEvents.matchId, matchId)))
    .orderBy(asc(courtScoreEvents.id));
}

const asConsole = (e: typeof courtScoreEvents.$inferSelect): ConsoleScore => ({ home: e.home, away: e.away, set: e.set, hs: e.hs, as: e.as });

/** Derive a match's sets from its stored console scores. */
export async function deriveMatch(tx: Tx, courtId: number, m: { id: number; format: MatchFormat }) {
  const ev = await eventsOf(tx, courtId, m.id);
  return { events: ev, derived: inferSets(ev.map(asConsole), m.format) };
}

/**
 * Store what the hub page posted. Messages are grouped by court; a court the director hasn't
 * mapped to a hub number raises an alert and is otherwise ignored. Duplicates (same court and seq)
 * are ignored, and a reboot starts the court's seq numbers over.
 */
export async function ingestHub(tx: Tx, tournamentId: number, msgs: PostedMsg[], now = new Date()) {
  const courtRows = await tx.select({ id: courts.id, hub: courts.hubCourt, name: courts.name }).from(courts).where(eq(courts.tournamentId, tournamentId));
  const byHub = new Map(courtRows.filter((c) => c.hub !== null).map((c) => [c.hub!, c]));
  const groups = new Map<number, PostedMsg[]>();
  for (const m of msgs) groups.set(m.court, [...(groups.get(m.court) ?? []), m]);
  const result = { courts: 0, newScores: 0, unmapped: [] as number[], statusChanged: false };

  for (const [hub, list] of groups) {
    const court = byHub.get(hub);
    if (!court) {
      result.unmapped.push(hub);
      await raise(tx, tournamentId, { key: `unmapped:h${hub}`, kind: "unmapped", courtId: null, matchId: null, message: `The hub is sending scores for court ${hub}, but no court has Hub court # ${hub}. Set it on the Advanced Features tab.` });
      continue;
    }
    await resolveKeys(tx, tournamentId, [`unmapped:h${hub}`]);
    result.courts++;
    const b = await boardFor(tx, tournamentId, court.id);
    let boot = b.boot;
    let rebootId = b.rebootId;
    // Last seq numbers seen, to notice a restart whose "reboot" message got lost.
    let lastSeq = b.raw?.seq ?? null;
    let lastHbSeq = b.raw?.hbSeq ?? null;
    let last: (PostedMsg & { t: "score" | "hb" }) | null = null;
    let lastEvent = (await tx.select().from(courtScoreEvents).where(eq(courtScoreEvents.courtId, court.id)).orderBy(sql`${courtScoreEvents.id} desc`).limit(1))[0] ?? null;

    for (const m of list) {
      if (m.t === "reboot") {
        if (m.rid !== rebootId) {
          boot++;
          rebootId = m.rid;
          lastSeq = null;
          lastHbSeq = null;
        }
        continue;
      }
      // Seq going backwards (beyond a retry or two) means the unit restarted without us hearing
      // the reboot: start a new seq range so its scores aren't mistaken for duplicates.
      const prevSeq = m.t === "score" ? lastSeq : lastHbSeq;
      // (A retry — att > 0 — of an old message is just late, not a restart.)
      if (prevSeq !== null && m.seq + 3 < prevSeq && !(m.t === "score" && m.att > 0)) {
        boot++;
        lastSeq = null;
        lastHbSeq = null;
      }
      if (m.t === "score") lastSeq = Math.max(lastSeq ?? 0, m.seq);
      else lastHbSeq = Math.max(lastHbSeq ?? 0, m.seq);
      last = m;
      const changed = !lastEvent || lastEvent.home !== m.home || lastEvent.away !== m.away || lastEvent.set !== m.set || lastEvent.hs !== m.hs || lastEvent.as !== m.as;
      // A score message is always stored (once). A heartbeat only fills a gap: when it shows a
      // score we never got a message for.
      if (m.t === "score" || changed) {
        const key = `${boot}:${m.t === "score" ? "s" : "h"}:${m.seq}`;
        const ins = await tx
          .insert(courtScoreEvents)
          .values({ tournamentId, courtId: court.id, matchId: b.matchId, key, home: m.home, away: m.away, set: m.set, hs: m.hs, as: m.as, at: now })
          .onConflictDoNothing()
          .returning();
        if (ins[0]) {
          lastEvent = ins[0];
          result.newScores++;
        }
      }
    }
    await tx
      .update(courtBoards)
      .set({
        boot,
        rebootId,
        receivedAt: now,
        raw: last
          ? { home: last.home, away: last.away, set: last.set, hs: last.hs, as: last.as, seq: lastSeq ?? undefined, hbSeq: lastHbSeq ?? undefined }
          : b.raw && { ...b.raw, seq: lastSeq ?? undefined, hbSeq: lastHbSeq ?? undefined },
        ...(last ? { rssi: last.rssi, hops: last.hops } : {}),
      })
      .where(eq(courtBoards.courtId, court.id));
    if (await refreshCourt(tx, tournamentId, court.id, now)) result.statusChanged = true;
  }
  // Keep the score history short: drop it a day after the match is final (or when it never had a match).
  if (Math.random() < 0.05) await pruneEvents(tx, tournamentId, now);
  return result;
}

export async function pruneEvents(tx: Tx, tournamentId: number, now = new Date()) {
  const dayAgo = new Date(now.getTime() - 24 * 3600_000);
  const old = tx
    .select({ id: matches.id })
    .from(matches)
    .where(and(eq(matches.status, "final"), lt(matches.finalizedAt, dayAgo)));
  await tx
    .delete(courtScoreEvents)
    .where(and(eq(courtScoreEvents.tournamentId, tournamentId), or(inArray(courtScoreEvents.matchId, old), and(isNull(courtScoreEvents.matchId), lt(courtScoreEvents.at, dayAgo)))));
}

/** The first match on the court that still needs playing: not final, both teams known, not already played out on the console. */
async function autoPick(tx: Tx, courtId: number, exclude: number[]) {
  for (const m of await courtMatches(tx, courtId)) {
    if (m.status === "final" || !m.teamAId || !m.teamBId || exclude.includes(m.id)) continue;
    const { derived, events } = await deriveMatch(tx, courtId, m);
    if (events.length && derived.over) continue; // played, waiting for the director to confirm
    return m;
  }
  return null;
}

/**
 * Bring a court up to date: pick the match its console is scoring, move points that belong to
 * the next match, work out sets, mark the match Live (if that setting is on), publish the state
 * for viewers, and raise or clear alerts.
 */
export async function refreshCourt(tx: Tx, tournamentId: number, courtId: number, now = new Date()): Promise<boolean> {
  let statusChanged = false;
  const b = await boardFor(tx, tournamentId, courtId);
  let matchId = b.matchId;
  let pinned = b.matchPinned;
  let homeIsA = b.homeIsA;
  let current = matchId ? await matchWithFormat(tx, matchId) : null;

  // A finished (confirmed) or moved match lets go of the court.
  if (current && (current.status === "final" || current.courtId !== courtId)) {
    current = null;
    pinned = false;
  }
  if (!current) {
    const pick = await autoPick(tx, courtId, []);
    current = pick ? { ...pick, tournamentId } : null;
    homeIsA = true;
  }
  // Points that arrived while no match was attached belong to the match now attached.
  if (current) await tx.update(courtScoreEvents).set({ matchId: current.id }).where(and(eq(courtScoreEvents.courtId, courtId), isNull(courtScoreEvents.matchId)));

  let derived: Derived | null = null;
  for (let guard = 0; current && guard < 5; guard++) {
    const r = await deriveMatch(tx, courtId, current);
    derived = r.derived;
    if (derived.nextMatchFrom === null) break;
    // The console was reset after this match ended and play started again: that's the next match.
    const moving = r.events.slice(derived.nextMatchFrom).map((e) => e.id);
    const next = await autoPick(tx, courtId, [current.id]);
    await tx.update(courtScoreEvents).set({ matchId: next?.id ?? null }).where(inArray(courtScoreEvents.id, moving));
    derived = (await deriveMatch(tx, courtId, current)).derived;
    if (!next) {
      current = null;
      break;
    }
    current = { ...next, tournamentId };
    pinned = false;
    homeIsA = true;
  }
  if (!current) derived = null;
  else if (!derived) derived = (await deriveMatch(tx, courtId, current)).derived;

  // Auto-live (a tournament setting, on unless turned off): the first point starts the match.
  if (current && derived && current.status === "scheduled" && current.teamAId && current.teamBId) {
    const [t] = await tx.select({ settings: tournaments.settings }).from(tournaments).where(eq(tournaments.id, tournamentId));
    const startAt = current.format.startAt ?? 0;
    const played = derived.sets.length > 0 || derived.current.home + derived.current.away > 2 * startAt;
    if (t?.settings.autoLive !== false && played) {
      const [first] = await eventsOf(tx, courtId, current.id);
      try {
        await saveScore(tx, tournamentId, { matchId: current.id, sets: current.sets, status: "live", expectedVersion: current.version, actor: HUB_ACTOR, reason: "First point on the court's scoreboard", now: first?.at ?? now });
        statusChanged = true;
      } catch {
        // Someone changed the match at the same moment; the next update tries again.
      }
    }
  }

  // Viewers see the set in play; once the match is over, its last set stays up as the "current" one.
  const shown = derived && derived.over && derived.sets.length ? { done: derived.sets.slice(0, -1), cur: derived.sets.at(-1)! } : derived ? { done: derived.sets, cur: derived.current } : null;
  const state: BoardState = shown
    ? { left: shown.cur.home, right: shown.cur.away, set: derived!.setNo, sets: shown.done.map((s) => ({ left: s.home, right: s.away })) }
    : { left: b.raw?.home ?? 0, right: b.raw?.away ?? 0 };
  await tx.update(courtBoards).set({ matchId: current?.id ?? null, matchPinned: pinned, homeIsA, derived, state }).where(eq(courtBoards.courtId, courtId));
  await syncCourtAlerts(tx, tournamentId, courtId);
  return statusChanged;
}

// ---------- alerts ----------

interface AlertSpec {
  key: string;
  kind: string;
  courtId: number | null;
  matchId: number | null;
  message: string;
}

/** Open (or re-open) an alert. A dismissed alert stays dismissed while its condition lasts. */
async function raise(tx: Tx, tournamentId: number, a: AlertSpec) {
  await tx
    .insert(courtAlerts)
    .values({ tournamentId, ...a })
    .onConflictDoUpdate({
      target: [courtAlerts.tournamentId, courtAlerts.key],
      set: {
        message: a.message,
        // Coming back after it went away: show it again (as new).
        createdAt: sql`case when ${courtAlerts.resolvedAt} is null then ${courtAlerts.createdAt} else now() end`,
        dismissedAt: sql`case when ${courtAlerts.resolvedAt} is null then ${courtAlerts.dismissedAt} else null end`,
        resolvedAt: null,
      },
    });
}

async function resolveKeys(tx: Tx, tournamentId: number, keys: string[]) {
  if (!keys.length) return;
  await tx
    .update(courtAlerts)
    .set({ resolvedAt: new Date() })
    .where(and(eq(courtAlerts.tournamentId, tournamentId), inArray(courtAlerts.key, keys), isNull(courtAlerts.resolvedAt)));
}

const label = (m: MatchRow) => `M${m.number}`;
const showSets = (sets: { home: number; away: number }[]) => sets.map((s) => `${s.home}–${s.away}`).join(", ");

/** Work out this court's alerts from scratch and make the stored ones match. */
export async function syncCourtAlerts(tx: Tx, tournamentId: number, courtId: number) {
  const [court] = await tx.select({ name: courts.name }).from(courts).where(eq(courts.id, courtId));
  const [b] = await tx.select().from(courtBoards).where(eq(courtBoards.courtId, courtId));
  const want: AlertSpec[] = [];
  const where = court?.name ?? "Court";
  const all = await courtMatches(tx, courtId);
  for (const m of all) {
    if (m.status === "final") continue;
    const { events, derived } = await deriveMatch(tx, courtId, m);
    if (!events.length) continue;
    const attached = b?.matchId === m.id;
    if (attached)
      for (const i of derived.issues)
        want.push({ key: `${i.kind}:c${courtId}:m${m.id}:s${i.set}`, kind: i.kind, courtId, matchId: m.id, message: `${where}, ${label(m)}: ${i.message}` });
    if (derived.over && !attached)
      want.push({
        key: `unconfirmed:m${m.id}`,
        kind: "unconfirmed",
        courtId,
        matchId: m.id,
        message: `${where}: the next match started, but ${label(m)} (${showSets(derived.sets)}) hasn't been confirmed. Confirm its result.`,
      });
    else if (derived.over)
      want.push({ key: `confirm:m${m.id}`, kind: "confirm", courtId, matchId: m.id, message: `${where}, ${label(m)} is over on the scoreboard (${showSets(derived.sets)}). Confirm the result.` });
  }
  for (const a of want) await raise(tx, tournamentId, a);
  // Anything else open for this court has been fixed.
  const keep = want.map((a) => a.key);
  await tx
    .update(courtAlerts)
    .set({ resolvedAt: new Date() })
    .where(
      and(
        eq(courtAlerts.tournamentId, tournamentId),
        eq(courtAlerts.courtId, courtId),
        isNull(courtAlerts.resolvedAt),
        keep.length ? notInArray(courtAlerts.key, keep) : sql`true`,
      ),
    );
}

export interface AlertView {
  id: number | null;
  kind: string;
  courtId: number | null;
  matchId: number | null;
  message: string;
  createdAt: string;
}

/** How long a court with a live match can be silent before it's flagged. */
export const SILENT_MS = 60_000;

/**
 * Open, undismissed alerts, newest first, plus "court went quiet" ones worked out now (a court
 * scoring a match that hasn't been heard from for a minute).
 */
export async function listAlerts(tx: Tx, tournamentId: number, now = new Date()): Promise<AlertView[]> {
  const rows = await tx
    .select()
    .from(courtAlerts)
    .where(and(eq(courtAlerts.tournamentId, tournamentId), isNull(courtAlerts.resolvedAt), isNull(courtAlerts.dismissedAt)))
    .orderBy(sql`${courtAlerts.createdAt} desc`);
  const out: AlertView[] = rows.map((r) => ({ id: r.id, kind: r.kind, courtId: r.courtId, matchId: r.matchId, message: r.message, createdAt: r.createdAt.toISOString() }));
  const quiet = await tx
    .select({ courtId: courtBoards.courtId, at: courtBoards.receivedAt, name: courts.name, number: matches.number, matchId: matches.id })
    .from(courtBoards)
    .innerJoin(courts, eq(courts.id, courtBoards.courtId))
    .innerJoin(matches, eq(matches.id, courtBoards.matchId))
    .where(and(eq(courtBoards.tournamentId, tournamentId), eq(matches.status, "live"), lt(courtBoards.receivedAt, new Date(now.getTime() - SILENT_MS))));
  for (const q of quiet)
    out.push({
      id: null,
      kind: "silent",
      courtId: q.courtId,
      matchId: q.matchId,
      message: `${q.name}: no scoreboard data for ${Math.round((now.getTime() - q.at.getTime()) / 60_000) || 1} min while M${q.number} is live. Check the court unit and the hub.`,
      createdAt: q.at.toISOString(),
    });
  return out;
}

export async function dismissAlert(tx: Tx, tournamentId: number, id: number) {
  await tx
    .update(courtAlerts)
    .set({ dismissedAt: new Date() })
    .where(and(eq(courtAlerts.id, id), eq(courtAlerts.tournamentId, tournamentId)));
}

// ---------- director overrides ----------

/**
 * Point a court at a different match (or back to automatic with null). With `moveScores`, the
 * points recorded for the match it was attached to move along (it was scoring the wrong match).
 */
export async function setCourtMatch(tx: Tx, tournamentId: number, courtId: number, matchId: number | null, moveScores: boolean) {
  const b = await boardFor(tx, tournamentId, courtId);
  if (matchId !== null) {
    const m = await matchWithFormat(tx, matchId);
    if (!m || m.tournamentId !== tournamentId) throw new Error("Match not found.");
    if (m.status === "final") throw new Error(`M${m.number} is already final. Reopen it on the Scores tab first.`);
  }
  if (moveScores && b.matchId && b.matchId !== matchId) {
    const old = await matchWithFormat(tx, b.matchId);
    if (old && old.status !== "final") {
      await tx.update(courtScoreEvents).set({ matchId }).where(and(eq(courtScoreEvents.courtId, courtId), eq(courtScoreEvents.matchId, b.matchId)));
      // The match it wrongly started goes back to not started, if the hub started it.
      if (old.status === "live" && old.sets.length === 0)
        await saveScore(tx, tournamentId, { matchId: old.id, sets: [], status: "scheduled", expectedVersion: old.version, actor: HUB_ACTOR, reason: "Scoreboard moved to another match" });
    }
  }
  await tx.update(courtBoards).set({ matchId, matchPinned: matchId !== null, homeIsA: true }).where(eq(courtBoards.courtId, courtId));
  await refreshCourt(tx, tournamentId, courtId);
}

/** HOME on the console is the other team. */
export async function swapSides(tx: Tx, tournamentId: number, courtId: number) {
  await boardFor(tx, tournamentId, courtId);
  await tx
    .update(courtBoards)
    .set({ homeIsA: sql`not ${courtBoards.homeIsA}` })
    .where(and(eq(courtBoards.courtId, courtId), eq(courtBoards.tournamentId, tournamentId)));
}

/** Save the director's confirmed result (final), then let the court move on. */
export async function confirmResult(tx: Tx, tournamentId: number, input: { matchId: number; sets: SetScore[]; expectedVersion: number; actor: string }) {
  const m = await matchWithFormat(tx, input.matchId);
  if (!m || m.tournamentId !== tournamentId) throw new Error("Match not found.");
  const r = await saveScore(tx, tournamentId, { matchId: m.id, sets: input.sets, status: "final", expectedVersion: input.expectedVersion, actor: input.actor, reason: `Confirmed from the scoreboard: ${formatSets(input.sets)}` });
  await tx.update(courtAlerts).set({ resolvedAt: new Date() }).where(and(eq(courtAlerts.matchId, m.id), isNull(courtAlerts.resolvedAt)));
  if (m.courtId) await refreshCourt(tx, tournamentId, m.courtId);
  return r;
}

/** Courts with a hub number, for the hub page and the confirm prompts. */
export async function hubView(tx: Tx, tournamentId: number) {
  const cs = await tx.select().from(courts).where(eq(courts.tournamentId, tournamentId)).orderBy(asc(courts.sortOrder), asc(courts.id));
  const boards = await tx.select().from(courtBoards).where(eq(courtBoards.tournamentId, tournamentId));
  const out = [];
  for (const c of cs) {
    const b = boards.find((x) => x.courtId === c.id) ?? null;
    const ms = (await courtMatches(tx, c.id)).filter((m) => m.status !== "final" || m.id === b?.matchId);
    // Played out on the console but not confirmed yet (attached or not).
    const waiting = [];
    for (const m of ms) {
      if (m.status === "final") continue;
      const { events, derived } = await deriveMatch(tx, c.id, m);
      if (events.length && derived.over) waiting.push({ matchId: m.id, derived });
    }
    out.push({
      court: { id: c.id, name: c.name, hubCourt: c.hubCourt },
      board: b && {
        matchId: b.matchId,
        pinned: b.matchPinned,
        homeIsA: b.homeIsA,
        heardAt: b.receivedAt.toISOString(),
        raw: b.raw,
        rssi: b.rssi,
        hops: b.hops,
        derived: b.derived,
      },
      matches: ms.map((m) => ({ id: m.id, number: m.number, label: m.label, status: m.status, teamAId: m.teamAId, teamBId: m.teamBId, version: m.version, sets: m.sets, format: m.format })),
      waiting,
    });
  }
  return out;
}

/** Courts whose hub number is set, by hub number (unused numbers mean nothing is mapped). */
export async function setHubCourt(tx: Tx, tournamentId: number, courtId: number, hubCourt: number | null) {
  if (hubCourt !== null) {
    const [taken] = await tx
      .select({ name: courts.name })
      .from(courts)
      .where(and(eq(courts.tournamentId, tournamentId), eq(courts.hubCourt, hubCourt), ne(courts.id, courtId)));
    if (taken) throw new Error(`${taken.name} already uses hub court ${hubCourt}.`);
  }
  await tx.update(courts).set({ hubCourt }).where(and(eq(courts.id, courtId), eq(courts.tournamentId, tournamentId)));
  if (hubCourt !== null) await resolveKeys(tx, tournamentId, [`unmapped:h${hubCourt}`]);
}
