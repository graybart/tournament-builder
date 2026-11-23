import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import { db } from "./client";
import { bracketSeeds, courts, matches, pools, poolTeams, teams, tournaments } from "./schema";
import { stagesOf } from "./brackets";
import { buildResolver, swissFinalOrder } from "./format";
import { encodeSlot, encodeSource } from "@/lib/slots";
import type { BracketSlot } from "@/engine/types";

export interface Option {
  value: string;
  label: string;
  group: string;
}

/** Everything the Format tab shows for one division. */
export async function getFormatView(tournamentId: number, divisionId: number | null) {
  return db.transaction(async (tx) => {
    const [t] = await tx.select().from(tournaments).where(eq(tournaments.id, tournamentId));
    if (!t) return null;
    const every = await stagesOf(tx, tournamentId);
    const divId = divisionId ?? every[0]?.divisionId ?? null;
    const mine = every.filter((s) => s.divisionId === divId);
    const ids = mine.map((s) => s.id);
    const [ms, seeds, teamRows, courtRows] = await Promise.all([
      ids.length ? tx.select().from(matches).where(inArray(matches.stageId, ids)).orderBy(asc(matches.round), asc(matches.bracketPos), asc(matches.id)) : [],
      ids.length ? tx.select().from(bracketSeeds).where(inArray(bracketSeeds.stageId, ids)).orderBy(asc(bracketSeeds.seed)) : [],
      tx.select().from(teams).where(eq(teams.tournamentId, tournamentId)).orderBy(asc(teams.seed), asc(teams.name)),
      tx.select().from(courts).where(eq(courts.tournamentId, tournamentId)).orderBy(asc(courts.sortOrder), asc(courts.id)),
    ]);
    const poolStageIds = mine.filter((s) => s.type === "pool").map((s) => s.id);
    const poolRows = poolStageIds.length ? await tx.select().from(pools).where(inArray(pools.stageId, poolStageIds)).orderBy(asc(pools.sortOrder)) : [];
    const members = poolRows.length ? await tx.select().from(poolTeams).where(inArray(poolTeams.poolId, poolRows.map((p) => p.id))) : [];
    const divTeams = teamRows.filter((x) => x.divisionId === divId);
    const r = await buildResolver(tx, tournamentId);
    const swiss = new Map<number, Awaited<ReturnType<typeof swissFinalOrder>>>();
    for (const s of mine.filter((x) => x.type === "swiss")) swiss.set(s.id, await swissFinalOrder(tx, tournamentId, s));

    // Every source a line (or a ref) can point at, labelled the way the bracket will show it.
    const slotOptions: Option[] = [];
    const add = (slot: BracketSlot, group: string) =>
      slotOptions.push({ value: encodeSlot(slot), label: r.label(slot, { divisionId: divId ?? 0 }), group });
    const seeded = divTeams.filter((x) => x.seed).length;
    for (let i = 1; i <= seeded; i++) add({ kind: "seed", seed: i }, "Division seed");
    for (const ps of mine.filter((s) => s.type === "pool")) {
      const ps_pools = poolRows.filter((p) => p.stageId === ps.id);
      const maxSize = Math.max(0, ...ps_pools.map((p) => members.filter((m) => m.poolId === p.id).length));
      for (let place = 1; place <= maxSize; place++) for (const p of ps_pools) add({ kind: "place", poolId: p.id, place }, `${ps.name}: places`);
      if (ps_pools.length > 1) {
        for (let place = 1; place <= maxSize; place++)
          for (let rank = 1; rank <= ps_pools.length; rank++) add({ kind: "bestOf", place, rank, stageId: ps.id }, `${ps.name}: across pools`);
      }
    }
    for (const sw of mine.filter((s) => s.type === "swiss")) {
      const n = seeds.filter((x) => x.stageId === sw.id).length;
      for (let i = 1; i <= n; i++) add({ kind: "rank", place: i, stageId: sw.id }, `${sw.name}: final order`);
    }
    for (const m of ms.filter((x) => mine.find((s) => s.id === x.stageId)?.type === "bracket")) {
      const st = mine.find((s) => s.id === m.stageId)!;
      add({ kind: "result", matchId: m.id, result: "winner" }, `${st.name}: results`);
      add({ kind: "result", matchId: m.id, result: "loser" }, `${st.name}: results`);
    }
    for (const x of divTeams) add({ kind: "team", teamId: x.id }, "A specific team");

    const matchName = (id: number) => {
      const m = ms.find((x) => x.id === id);
      if (!m) return "?";
      const st = mine.find((s) => s.id === m.stageId);
      return `${st?.name ?? ""} ${m.label ?? `M${m.number}`}`.trim();
    };
    const refOptions: Option[] = [
      { value: "", label: "No ref", group: "" },
      ...ms.flatMap((m) => [
        { value: encodeSource({ kind: "winner", matchId: m.id }), label: `Winner of ${matchName(m.id)}`, group: "Match results" },
        { value: encodeSource({ kind: "loser", matchId: m.id }), label: `Loser of ${matchName(m.id)}`, group: "Match results" },
      ]),
      ...slotOptions.filter((o) => o.group !== "A specific team" && !o.group.endsWith("results")).map((o) => ({ ...o, value: `slot:${o.value}` })),
      ...slotOptions.filter((o) => o.group === "A specific team").map((o) => ({ ...o, value: `slot:${o.value}` })),
    ];

    return {
      tournament: t,
      divisionId: divId,
      stages: mine,
      matches: ms,
      seeds,
      teams: divTeams,
      allTeams: teamRows,
      courts: courtRows,
      pools: poolRows.map((p) => ({ ...p, teamIds: members.filter((m) => m.poolId === p.id).sort((a, b) => a.position - b.position).map((m) => m.teamId) })),
      swiss,
      slotOptions,
      refOptions,
      matchName,
    };
  });
}

export type FormatView = NonNullable<Awaited<ReturnType<typeof getFormatView>>>;
