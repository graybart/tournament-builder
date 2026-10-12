/**
 * Seed a realistic fake tournament for end-to-end testing.
 *
 *   pnpm db:seed                          # pools -> bracket (default)
 *   pnpm db:seed --format pool-swiss-bracket
 *   pnpm db:seed --no-schedule            # teams and pools only
 *   pnpm db:seed --played 3               # rounds of pool play already final (default 3 of 6; 0 = none)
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
import type { Tx } from "../src/db/client";
import { DEFAULT_POOL_FORMAT, DEFAULT_SETTINGS, defaultTiebreakers, type TournamentFormat } from "../src/engine/types";

const { courts, divisions, pools, poolTeams, stages, teams, tournaments } = schema;

const args = process.argv.slice(2);
const fmtArg = args[args.indexOf("--format") + 1];
const format: TournamentFormat = fmtArg === "pool-swiss-bracket" ? "pool_swiss_bracket" : "pool_bracket";

const withSchedule = !args.includes("--no-schedule");
const playedArg = args.indexOf("--played");
const playedRounds = playedArg >= 0 ? Number(args[playedArg + 1] ?? 3) : 3;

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

// Next Saturday, local date string.
function nextSaturday(): string {
  const d = new Date();
  d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7 || 7));
  return d.toISOString().slice(0, 10);
}

const date = nextSaturday();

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
  const [div] = await tx.insert(divisions).values({ tournamentId: t!.id, name: "Open" }).returning();
  await tx
    .insert(courts)
    .values(Array.from({ length: COURTS }, (_, i) => ({ tournamentId: t!.id, name: `Court ${i + 1}`, sortOrder: i })));

  const [stage] = await tx
    .insert(stages)
    .values({
      divisionId: div!.id,
      type: "pool",
      name: "Pool Play",
      matchFormat: DEFAULT_POOL_FORMAT,
      config: { roundRobin: "full", tiebreakers: defaultTiebreakers(DEFAULT_POOL_FORMAT) },
      startsAt: new Date(`${date}T08:00:00-04:00`),
    })
    .returning();

  const teamRows = await tx
    .insert(teams)
    .values(TEAMS.map(([name, club], i) => ({ tournamentId: t!.id, divisionId: div!.id, name, club, seed: i + 1 })))
    .returning();

  const sizes = poolSizes(teamRows.length, POOLS);
  const poolRows = await tx
    .insert(pools)
    .values(sizes.map((_, i) => ({ stageId: stage!.id, name: `Pool ${poolName(i)}`, sortOrder: i })))
    .returning();
  const links = snakeDistribute(orderBySeed(teamRows), sizes).flatMap((members, p) =>
    members.map((team, position) => ({ poolId: poolRows[p]!.id, teamId: team.id, position })),
  );
  await tx.insert(poolTeams).values(links);

  const matchCount = withSchedule ? await generatePoolSchedule(tx as unknown as Tx, t!.id) : 0;

  // Play the first N rounds on every court (final), and start the next round (live).
  let finals = 0;
  if (withSchedule && playedRounds > 0) {
    const seedOf = new Map(teamRows.map((tm) => [tm.id, tm.seed ?? 99]));
    const scheduled = await tx.select().from(schema.matches).where(eq(schema.matches.stageId, stage!.id));
    const start = new Date(`${date}T08:00:00-04:00`).getTime();
    for (const m of scheduled.sort((a, b) => (a.queueOrder ?? 0) - (b.queueOrder ?? 0))) {
      const q = m.queueOrder ?? 0;
      if (q > playedRounds) continue;
      const sA = seedOf.get(m.teamAId!)!;
      const sB = seedOf.get(m.teamBId!)!;
      const sets = [playSet(sA, sB, 25), playSet(sA, sB, 25)];
      const isLive = q === playedRounds;
      const at = new Date(start + q * 50 * 60_000 + (isLive ? 10 : 45) * 60_000);
      // Mark live at its start, then final 45 minutes later (gives realistic actual times).
      await saveScore(tx as unknown as Tx, t!.id, {
        matchId: m.id,
        sets: isLive ? [sets[0]!] : [],
        status: "live",
        expectedVersion: m.version,
        actor: "Seed script",
        now: new Date(start + q * 50 * 60_000),
      });
      if (!isLive) {
        await saveScore(tx as unknown as Tx, t!.id, {
          matchId: m.id,
          sets,
          status: "final",
          expectedVersion: m.version + 1,
          actor: "Seed script",
          now: at,
        });
        finals++;
      }
    }
  }

  console.log(
    `Seeded "${t!.name}" (${format}) on ${date}: ${teamRows.length} teams, pools of [${sizes.join(", ")}], ${COURTS} courts` +
      (withSchedule ? `, ${matchCount} pool matches starting 8:00 AM (${finals} final).` : "."),
  );
});

await sql.end();
