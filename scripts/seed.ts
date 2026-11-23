/**
 * Seed a realistic fake tournament for end-to-end testing.
 *
 *   pnpm db:seed                          # pools -> bracket (default)
 *   pnpm db:seed --format pool-swiss-bracket
 *   pnpm db:seed --no-schedule            # teams and pools only
 *   pnpm db:seed --played 3               # rounds of pool play already final (default 3 of 6; 0 = none)
 *   pnpm db:seed --played all             # pool play finished; first bracket (or Swiss) round played
 *   pnpm db:seed --divisions              # two divisions: Men's (22 teams, Courts 1–6) and Women's (12 teams, Courts 7–9)
 *   pnpm db:seed --format gt-classic      # GT Classic: Swiss 1–16 + pools 17–24 → play-in, Gold/Silver/Bronze
 *   pnpm db:seed --format gt-classic --played 3   # steps played: 1 = Swiss R1 (default), 2 = R2, 3 = R3 + pools,
 *                                                 # 4 = play-in, 5 = quarterfinals, 6 = semis, all = whole day
 *
 * Re-running replaces the demo tournament (matched by slug) and makes it the active one.
 * Later phases extend this script with schedules, scores, and brackets.
 */
import { config } from "dotenv";
config({ path: ".env.local" });
config();

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../src/db/schema";
import { orderBySeed, poolName, poolSizes, snakeDistribute } from "../src/engine/pools";
import { generatePoolSchedule } from "../src/db/schedule";
import { saveScore } from "../src/db/scores";
import { createBracketStage, createSwissStage, generateSwissRound } from "../src/db/brackets";
import type { Tx } from "../src/db/client";
import { zonedToUtc } from "../src/lib/time";
import { DEFAULT_BEST_OF_3, DEFAULT_POOL_FORMAT, DEFAULT_SETTINGS, defaultTiebreakers, type TournamentFormat } from "../src/engine/types";

const { courts, divisions, pools, poolTeams, stages, teams, tournaments } = schema;

const args = process.argv.slice(2);
const fmtArg = args[args.indexOf("--format") + 1];
const format: TournamentFormat = fmtArg === "pool-swiss-bracket" ? "pool_swiss_bracket" : "pool_bracket";

const withSchedule = !args.includes("--no-schedule");
const playedArg = args.indexOf("--played");
const playedRaw = playedArg >= 0 ? (args[playedArg + 1] ?? "3") : "3";
const playedRounds = playedRaw === "all" ? 99 : Number(playedRaw);
const multi = args.includes("--divisions");

// Deterministic RNG so every seed run produces the same results.
let rngState = 20261017;
const rand = () => {
  rngState = (rngState * 1103515245 + 12345) % 2147483648;
  return rngState / 2147483648;
};
/** A realistic set: stronger team (lower seed) wins more often; occasional extra points. */
function playSet(seedA: number, seedB: number, target: number) {
  const pA = 0.5 + Math.max(-0.35, Math.min(0.35, (seedB - seedA) * 0.03));
  const aWins = rand() < pA;
  const extended = rand() < 0.15;
  const win = extended ? target + 1 + Math.floor(rand() * 3) : target;
  const lose = extended ? win - 2 : Math.max(8, target - 2 - Math.floor(rand() * 12));
  return aWins ? { a: win, b: lose } : { a: lose, b: win };
}
const SLUG = "demo-classic";
const POOLS = 6;
const COURTS = 6;
// Second division for --divisions: 12 teams in three pools of 4 on Courts 7–9, clubs shared.
const WOMEN: [name: string, club: string][] = [
  ["Georgia Tech Gold W", "Georgia Tech"],
  ["UGA Red W", "Georgia"],
  ["Clemson W", "Clemson"],
  ["Tennessee W", "Tennessee"],
  ["Florida W", "Florida"],
  ["Auburn W", "Auburn"],
  ["Emory W", "Emory"],
  ["Georgia Tech White W", "Georgia Tech"],
  ["Vanderbilt W", "Vanderbilt"],
  ["Kennesaw State W", "Kennesaw State"],
  ["Mercer W", "Mercer"],
  ["Georgia State W", "Georgia State"],
];
// 22 teams -> four pools of 4 and two pools of 3, to exercise uneven pools.
const TEAMS: [name: string, club: string][] = [
  ["Georgia Tech Gold", "Georgia Tech"],
  ["UGA Red", "Georgia"],
  ["Clemson Orange", "Clemson"],
  ["Auburn", "Auburn"],
  ["Tennessee", "Tennessee"],
  ["Florida", "Florida"],
  ["Alabama", "Alabama"],
  ["South Carolina", "South Carolina"],
  ["Georgia Tech White", "Georgia Tech"],
  ["Vanderbilt", "Vanderbilt"],
  ["Florida State", "Florida State"],
  ["UGA Black", "Georgia"],
  ["Emory", "Emory"],
  ["Ole Miss", "Ole Miss"],
  ["Clemson Purple", "Clemson"],
  ["UCF", "UCF"],
  ["Mississippi State", "Mississippi State"],
  ["Kennesaw State", "Kennesaw State"],
  ["Georgia State", "Georgia State"],
  ["Georgia Southern", "Georgia Southern"],
  ["Charlotte", "Charlotte"],
  ["Mercer", "Mercer"],
];

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const sql = postgres(url, { max: 1, prepare: false });
const db = drizzle(sql, { schema, casing: "snake_case" });

// Next Saturday in Eastern time (the demo's time zone), as "YYYY-MM-DD".
function nextSaturday(): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ((6 - d.getUTCDay() + 7) % 7 || 7));
  return d.toISOString().slice(0, 10);
}

const date = nextSaturday();

if (fmtArg === "gt-classic") {
  await seedGtClassic();
  await sql.end();
  process.exit(0);
}

async function seedGtClassic() {
  const GT = "gt-classic-demo";
  const names = [
    "GT A", "CCU", "Auburn A", "USC A", "GT Alumni 1", "GT Alumni 2", "GSU A", "Emory A",
    "UGA A", "GCSU A", "KSU A", "Anderson", "GT B", "Mercer", "UNG", "JSU",
    "GT C", "USC B", "Auburn B", "KSU B", "UGA B", "GSU B", "Emory B", "GCSU B",
  ];
  const steps = playedRaw === "all" ? 99 : playedArg >= 0 ? Number(playedRaw) : 1;
  const { createGtClassic } = await import("../src/db/presets");
  const { proposeDraw, publishDraw } = await import("../src/db/format");
  const { playMatch } = await import("../src/db/simulate");
  await db.transaction(async (tx) => {
    const T = tx as unknown as Tx;
    await tx.delete(tournaments).where(eq(tournaments.slug, GT));
    await tx.update(tournaments).set({ isActive: false }).where(eq(tournaments.isActive, true));
    const [t] = await tx
      .insert(tournaments)
      .values({ slug: GT, name: "GT Classic (demo)", venue: "CRC, Georgia Tech", startDate: date, endDate: date, isActive: true, settings: { ...DEFAULT_SETTINGS, defaultMatchMinutes: 45 }, revision: 1 })
      .returning();
    await tx.insert(courts).values(Array.from({ length: 6 }, (_, i) => ({ tournamentId: t!.id, name: `Court ${i + 1}`, sortOrder: i })));
    const [div] = await tx.insert(divisions).values({ tournamentId: t!.id, name: "Open", code: "", sortOrder: 0, courtIds: [] }).returning();
    await tx.insert(stages).values({
      divisionId: div!.id,
      type: "pool",
      name: "Pool Play",
      matchFormat: DEFAULT_POOL_FORMAT,
      config: { roundRobin: "full", tiebreakers: defaultTiebreakers(DEFAULT_POOL_FORMAT) },
    });
    await tx.insert(teams).values(names.map((n, i) => ({ tournamentId: t!.id, divisionId: div!.id, name: n, club: n.replace(/ (A|B|C|\d)$/, ""), seed: i + 1 })));
    const built = await createGtClassic(T, t!.id, { divisionId: div!.id });
    const swissId = built.swissStageId;
    const at = (hhmm: string) => zonedToUtc(`${date}T${hhmm}`, "America/New_York");
    const all = async () => {
      const ids = (await tx.select().from(stages).where(eq(stages.divisionId, div!.id))).map((s) => s.id);
      const rows = await tx.select().from(schema.matches);
      return rows.filter((m) => ids.includes(m.stageId));
    };
    const stageName = new Map((await tx.select().from(stages).where(eq(stages.divisionId, div!.id))).map((s) => [s.id, s.name]));
    const playWhere = async (pick: (m: typeof schema.matches.$inferSelect) => boolean, when: string) => {
      for (const m of (await all()).filter((x) => x.status !== "final" && x.teamAId && x.teamBId && pick(x))) await playMatch(T, t!.id, m.id, rand, 0.75, at(when));
    };
    const pool = (m: typeof schema.matches.$inferSelect, upTo: number) => m.poolId !== null && m.round <= upTo;
    const done: string[] = [];
    if (steps >= 1) {
      await playWhere((m) => m.stageId === swissId && m.round === 1, "10:55");
      await playWhere((m) => pool(m, 2), "10:40");
      done.push("Swiss round 1");
    }
    if (steps >= 2) {
      await proposeDraw(T, t!.id, swissId, { seed: 11 });
      await publishDraw(T, t!.id, swissId);
      await playWhere((m) => m.stageId === swissId && m.round === 2, "12:55");
      await playWhere((m) => pool(m, 5), "12:55");
      done.push("round 2");
    }
    if (steps >= 3) {
      await proposeDraw(T, t!.id, swissId, { seed: 12 });
      await publishDraw(T, t!.id, swissId);
      await playWhere((m) => pool(m, 6), "13:40");
      await playWhere((m) => m.stageId === swissId, "14:15");
      done.push("round 3 and pools");
    }
    const named = (n: string) => (m: typeof schema.matches.$inferSelect) => stageName.get(m.stageId) === n;
    if (steps >= 4) {
      await playWhere(named("Silver Play-In"), "14:15");
      done.push("play-in");
    }
    for (const [step, round, label, when] of [[5, 1, "quarterfinals", "16:15"], [6, 2, "semis", "17:15"], [7, 3, "finals", "18:15"]] as const) {
      if (steps < step) break;
      await playWhere((m) => ["Gold", "Silver", "Bronze"].includes(stageName.get(m.stageId)!) && m.round === round, when);
      done.push(label);
    }
    console.log(`Seeded "GT Classic (demo)" on ${date}: ${built.stages.join(" → ")}. Played: ${done.join(", ") || "nothing"}.`);
  });
}

await db.transaction(async (tx) => {
  await tx.delete(tournaments).where(eq(tournaments.slug, SLUG));
  await tx.update(tournaments).set({ isActive: false }).where(eq(tournaments.isActive, true));

  const [t] = await tx
    .insert(tournaments)
    .values({
      slug: SLUG,
      name: "Demo Classic",
      venue: "Campus Recreation Center, Atlanta",
      startDate: date,
      endDate: date,
      isActive: true,
      settings: { ...DEFAULT_SETTINGS, format },
      revision: 1,
    })
    .returning();
  const totalCourts = multi ? COURTS + 3 : COURTS;
  const courtRows = await tx
    .insert(courts)
    .values(Array.from({ length: totalCourts }, (_, i) => ({ tournamentId: t!.id, name: `Court ${i + 1}`, sortOrder: i })))
    .returning();
  if (multi) await tx.update(tournaments).set({ settings: { ...DEFAULT_SETTINGS, format, multiDivision: true } }).where(eq(tournaments.id, t!.id));

  const T = tx as unknown as Tx;
  const start = zonedToUtc(`${date}T08:00`, "America/New_York").getTime();
  const MIN = 60_000;
  const summary: string[] = [];

  async function seedDivision(name: string, code: string, list: [string, string][], poolCount: number, courtIds: number[], swiss: boolean) {
    const [div] = await tx
      .insert(divisions)
      .values({ tournamentId: t!.id, name, code, sortOrder: summary.length, courtIds: multi ? courtIds : [] })
      .returning();
    const [stage] = await tx
      .insert(stages)
      .values({
        divisionId: div!.id,
        type: "pool",
        name: "Pool Play",
        matchFormat: DEFAULT_POOL_FORMAT,
        config: { roundRobin: "full", tiebreakers: defaultTiebreakers(DEFAULT_POOL_FORMAT) },
        startsAt: new Date(start),
      })
      .returning();
    const teamRows = await tx
      .insert(teams)
      .values(list.map(([n, club], i) => ({ tournamentId: t!.id, divisionId: div!.id, name: n, club, seed: i + 1 })))
      .returning();
    const sizes = poolSizes(teamRows.length, poolCount);
    const poolRows = await tx
      .insert(pools)
      .values(sizes.map((_, i) => ({ stageId: stage!.id, name: `Pool ${poolName(i)}`, sortOrder: i })))
      .returning();
    const links = snakeDistribute(orderBySeed(teamRows), sizes).flatMap((members, p) =>
      members.map((team, position) => ({ poolId: poolRows[p]!.id, teamId: team.id, position })),
    );
    await tx.insert(poolTeams).values(links);

    const matchCount = withSchedule ? await generatePoolSchedule(T, t!.id, div!.id, courtIds) : 0;
    const seedOf = new Map(teamRows.map((tm) => [tm.id, tm.seed ?? 99]));

    /** Mark a match live at `liveAt`; if `finalAt` is given, finish it then with realistic sets. */
    async function play(m: typeof schema.matches.$inferSelect, bestOf3: boolean, liveAt: number, finalAt: number | null) {
      const sA = seedOf.get(m.teamAId!)!;
      const sB = seedOf.get(m.teamBId!)!;
      const sets = [playSet(sA, sB, 25), playSet(sA, sB, 25)];
      if (bestOf3 && (sets[0]!.a > sets[0]!.b) !== (sets[1]!.a > sets[1]!.b)) sets.push(playSet(sA, sB, 15));
      await saveScore(T, t!.id, {
        matchId: m.id,
        sets: finalAt === null ? [sets[0]!] : [],
        status: "live",
        expectedVersion: m.version,
        actor: "Seed script",
        now: new Date(liveAt),
      });
      if (finalAt !== null) {
        await saveScore(T, t!.id, { matchId: m.id, sets, status: "final", expectedVersion: m.version + 1, actor: "Seed script", now: new Date(finalAt) });
      }
    }

    // Play the first N rounds on every court (final), and start the next round (live).
    let finals = 0;
    if (withSchedule && playedRounds > 0) {
      const scheduled = await tx.select().from(schema.matches).where(eq(schema.matches.stageId, stage!.id));
      for (const m of scheduled.sort((x, y) => (x.queueOrder ?? 0) - (y.queueOrder ?? 0))) {
        const q = m.queueOrder ?? 0;
        if (q > playedRounds) continue;
        const isLive = q === playedRounds;
        await play(m, false, start + q * 50 * MIN, isLive ? null : start + q * 50 * MIN + 45 * MIN);
        if (!isLive) finals++;
      }
    }

    // Later stages: brackets (and Swiss). Fixed slots: each line is tied to a place ("1st Pool A").
    const later: string[] = [];
    if (withSchedule) {
      if (!swiss) {
        const gold = await createBracketStage(T, t!.id, {
          name: "Gold",
          sourceStageId: stage!.id,
          entry: { from: 1, to: 2 },
          thirdPlace: true,
          format: DEFAULT_BEST_OF_3,
        });
        await createBracketStage(T, t!.id, { name: "Silver", sourceStageId: stage!.id, entry: { from: 3, to: 4 }, thirdPlace: false, format: DEFAULT_BEST_OF_3 });
        later.push("Gold and Silver brackets");
        if (playedRounds >= 99) {
          const r1 = (await tx.select().from(schema.matches).where(eq(schema.matches.stageId, gold.stage.id))).filter(
            (m) => m.round === 1 && m.teamAId && m.teamBId,
          );
          for (const m of r1) await play(m, true, start + 6 * 50 * MIN, start + 6 * 50 * MIN + 60 * MIN);
          later.push(`${r1.length} Gold round-1 matches played`);
        }
      } else {
        const sw = await createSwissStage(T, t!.id, { divisionId: div!.id, rounds: 3, format: DEFAULT_POOL_FORMAT });
        await createBracketStage(T, t!.id, { name: "Gold", sourceStageId: sw.id, entry: { from: 1, to: 8 }, thirdPlace: true, format: DEFAULT_BEST_OF_3 });
        later.push("Swiss (3 rounds) and a Gold bracket from the top 8");
        if (playedRounds >= 99) {
          await generateSwissRound(T, t!.id, sw.id);
          const r1 = await tx.select().from(schema.matches).where(eq(schema.matches.stageId, sw.id));
          for (const m of r1) await play(m, false, start + 6 * 50 * MIN, start + 6 * 50 * MIN + 45 * MIN);
          later.push(`Swiss round 1 played`);
        }
      }
    }
    summary.push(
      `${name}: ${teamRows.length} teams, pools of [${sizes.join(", ")}], ${courtIds.length} courts` +
        (withSchedule ? `, ${matchCount} pool matches (${playedRounds >= 99 ? "all" : finals} final); ${later.join("; ")}` : ""),
    );
  }

  const ids = courtRows.map((c) => c.id);
  await seedDivision(multi ? "Men's Open" : "Open", multi ? "M" : "", TEAMS, POOLS, ids.slice(0, COURTS), format === "pool_swiss_bracket");
  if (multi) await seedDivision("Women's Open", "W", WOMEN, 3, ids.slice(COURTS), false);

  console.log(`Seeded "${t!.name}" (${format}) on ${date}, pool play from 8:00 AM:\n  ${summary.join("\n  ")}`);
});

await sql.end();
