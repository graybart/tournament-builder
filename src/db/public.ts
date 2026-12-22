import "server-only";
import { cache } from "react";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { db, type Tx } from "./client";
import { bracketSeeds, courtBoards, courts, divisions, matches, pools, poolTeams, stages, teams, tournaments } from "./schema";
import { sideLabels, swissFinalOrder, swissPlaceholders } from "./format";
import { normalizeHome } from "@/lib/homeBlocks";
import { getSiteSettings } from "./site";
import { poolStandings } from "@/lib/poolStandings";
import type { BracketStageConfig, SwissStageConfig } from "@/engine/types";
import type { Snapshot } from "@/lib/snapshot";

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** Current revision for a slug (cheap; polled by every viewer through the CDN). */
export async function getRevision(slug: string) {
  const [t] = await db
    .select({
      id: tournaments.id,
      rev: tournaments.revision,
      updatedAt: tournaments.updatedAt,
      // Any court scoreboard reported in the last 2 minutes? Pages only poll boards when so.
      // Only when live scoreboards are on for this tournament.
      boards: sql<boolean>`coalesce((${tournaments.settings}->>'liveScoreboards')::boolean, false) and exists (select 1 from ${courtBoards} where ${courtBoards.tournamentId} = ${tournaments.id} and ${courtBoards.receivedAt} > now() - interval '2 minutes')`,
    })
    .from(tournaments)
    .where(eq(tournaments.slug, slug));
  return t ?? null;
}

/**
 * Build the public snapshot in one read-only, repeatable-read transaction so the revision and the
 * data always agree. Deduped per request with React `cache`.
 */
export const getPublicSnapshot = cache(async (slug: string): Promise<Snapshot | null> => {
  return db.transaction(
    async (tx) => {
      const [t] = await tx.select().from(tournaments).where(eq(tournaments.slug, slug));
      const streamsOn = !!t?.settings.streamLinks;
      const scoresOn = !!t?.settings.liveScoreboards;
      if (!t) return null;
      const site = await getSiteSettings(tx as unknown as Tx);
      const divs = await tx
        .select()
        .from(divisions)
        .where(eq(divisions.tournamentId, t.id))
        .orderBy(asc(divisions.sortOrder), asc(divisions.id));
      const divIds = divs.map((d) => d.id);
      const [courtRows, teamRows, stageRows] = await Promise.all([
        tx.select().from(courts).where(eq(courts.tournamentId, t.id)).orderBy(asc(courts.sortOrder), asc(courts.id)),
        tx.select().from(teams).where(eq(teams.tournamentId, t.id)).orderBy(asc(teams.name)),
        divIds.length
          ? tx.select().from(stages).where(inArray(stages.divisionId, divIds)).orderBy(asc(stages.sortOrder), asc(stages.id))
          : Promise.resolve([] as (typeof stages.$inferSelect)[]),
      ]);
      const stageIds = stageRows.map((s) => s.id);
      const [poolRows, matchRows, seedRows] = stageIds.length
        ? await Promise.all([
            tx.select().from(pools).where(inArray(pools.stageId, stageIds)).orderBy(asc(pools.sortOrder), asc(pools.id)),
            tx.select().from(matches).where(inArray(matches.stageId, stageIds)).orderBy(asc(matches.number)),
            tx.select().from(bracketSeeds).where(inArray(bracketSeeds.stageId, stageIds)).orderBy(asc(bracketSeeds.seed)),
          ])
        : [[], [], []];
      const members = poolRows.length
        ? await tx.select().from(poolTeams).where(inArray(poolTeams.poolId, poolRows.map((p) => p.id))).orderBy(asc(poolTeams.position))
        : [];

      const nameOf = new Map(teamRows.map((x) => [x.id, x.name]));
      const name = (id: number) => nameOf.get(id) ?? "?";

      const snapPools: Snapshot["pools"] = [];
      for (const s of stageRows.filter((x) => x.type === "pool")) {
        const ps = poolRows.filter((p) => p.stageId === s.id);
        const all = poolStandings(s, ps, members, matchRows.filter((m) => m.stageId === s.id), name);
        for (const p of all) {
          snapPools.push({
            id: p.pool.id,
            stageId: s.id,
            name: p.pool.name,
            teamIds: members.filter((m) => m.poolId === p.pool.id).map((m) => m.teamId),
            standings: p.rows,
            completed: p.completed,
            total: p.total,
            overridden: p.overridden,
          });
        }
      }

      const swiss: Snapshot["swiss"] = {};
      for (const s of stageRows.filter((x) => x.type === "swiss")) {
        swiss[s.id] = (await swissFinalOrder(tx as unknown as Tx, t.id, s)).rows;
      }

      const labels = await sideLabels(tx as unknown as Tx, t.id);
      const placeholders = await swissPlaceholders(tx as unknown as Tx, t.id);

      const seeds: Snapshot["seeds"] = {};
      for (const r of seedRows) (seeds[r.stageId] ??= []).push({ seed: r.seed, teamId: r.teamId, label: r.label, slot: r.slot ?? null });

      return {
        rev: t.revision,
        updatedAt: t.updatedAt.toISOString(),
        generatedAt: new Date().toISOString(),
        tournament: {
          name: t.name,
          slug: t.slug,
          venue: t.venue,
          startDate: t.startDate,
          endDate: t.endDate,
          timezone: t.timezone,
          staleAfterMinutes: site.staleAfterMinutes,
          minutesPerMatch: site.defaultMatchMinutes,
          multiDivision: !!t.settings.multiDivision,
          about: t.about,
          logoUrl: t.logoUrl,
          home: normalizeHome(t.settings.home),
        },
        divisions: divs.map((d) => ({ id: d.id, name: d.name, code: d.code, courtIds: d.courtIds })),
        // Advanced features only reach viewers while they're turned on.
        courts: courtRows.map((c) => ({ id: c.id, name: c.name, stream: streamsOn ? c.streamUrl : null, score: scoresOn ? c.scoreUrl : null })),
        teams: teamRows.map((x) => ({ id: x.id, name: x.name, club: x.club, divisionId: x.divisionId })),
        stages: stageRows.map((s) => ({
          id: s.id,
          divisionId: s.divisionId,
          type: s.type,
          name: s.name,
          order: s.sortOrder,
          format: s.matchFormat,
          startsAt: iso(s.startsAt),
          sourceStageId: s.type === "pool" ? null : ((s.config as BracketStageConfig | SwissStageConfig).sourceStageId ?? null),
          rounds: s.type === "swiss" ? (s.config as SwissStageConfig).rounds : null,
          byes: s.type === "swiss" ? ((s.config as SwissStageConfig).byes ?? []) : [],
          entry: s.type === "bracket" ? (s.config as BracketStageConfig).entry : null,
          seeding: s.type === "bracket" ? ((s.config as BracketStageConfig).seeding ?? "ranked") : null,
        })),
        pools: snapPools,
        matches: matchRows.map((m) => ({
          id: m.id,
          number: m.number,
          stageId: m.stageId,
          poolId: m.poolId,
          round: m.round,
          pos: m.bracketPos,
          a: m.teamAId,
          b: m.teamBId,
          work: m.workTeamId,
          aSrc: m.teamASource,
          bSrc: m.teamBSource,
          courtId: m.courtId,
          queue: m.queueOrder,
          est: iso(m.estStart),
          notBefore: iso(m.notBefore),
          start: iso(m.actualStart),
          end: iso(m.actualEnd),
          status: m.status,
          sets: m.sets,
          changedAt: iso(m.scoreChangedAt),
          fin: iso(m.finalizedAt),
          review: m.needsReview,
          stream: streamsOn ? m.streamUrl : null,
          fmt: m.matchFormat ?? null,
          tag: m.label ?? null,
          min: m.minutes ?? null,
          aLabel: labels.get(m.id)?.a ?? null,
          bLabel: labels.get(m.id)?.b ?? null,
          workLabel: labels.get(m.id)?.work ?? null,
        })).concat(
          placeholders.map((p) => ({
            id: -p.number,
            number: p.number,
            stageId: p.stageId,
            poolId: null,
            round: p.round,
            pos: null,
            a: null,
            b: null,
            work: null,
            aSrc: null,
            bSrc: null,
            courtId: p.courtId,
            queue: null,
            est: iso(p.start),
            notBefore: iso(p.start),
            start: null,
            end: null,
            status: "scheduled" as const,
            sets: [],
            changedAt: null,
            fin: null,
            review: false,
            stream: null,
            fmt: null,
            tag: p.tag,
            min: null,
            aLabel: p.label,
            bLabel: p.label,
            workLabel: null,
            ph: true,
          })),
        ),
        seeds,
        swiss,
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
});
