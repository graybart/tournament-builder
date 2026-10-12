/**
 * Seed a realistic fake tournament for end-to-end testing.
 *
 *   pnpm db:seed                          # pools -> bracket (default)
 *   pnpm db:seed --format pool-swiss-bracket
 *   pnpm db:seed --no-schedule            # teams and pools only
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
import type { Tx } from "../src/db/client";
import { DEFAULT_POOL_FORMAT, DEFAULT_SETTINGS, defaultTiebreakers, type TournamentFormat } from "../src/engine/types";

const { courts, divisions, pools, poolTeams, stages, teams, tournaments } = schema;

const args = process.argv.slice(2);
const fmtArg = args[args.indexOf("--format") + 1];
const format: TournamentFormat = fmtArg === "pool-swiss-bracket" ? "pool_swiss_bracket" : "pool_bracket";

const withSchedule = !args.includes("--no-schedule");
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

  console.log(
    `Seeded "${t!.name}" (${format}) on ${date}: ${teamRows.length} teams, pools of [${sizes.join(", ")}], ${COURTS} courts` +
      (withSchedule ? `, ${matchCount} pool matches starting 8:00 AM.` : "."),
  );
});

await sql.end();
