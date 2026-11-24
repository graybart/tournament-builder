import { notFound } from "next/navigation";
import { ExternalLink, TriangleAlert } from "lucide-react";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { divisions, formatTemplates, matches } from "@/db/schema";
import { getFormatView } from "@/db/formatView";
import { getSiteSettings } from "@/db/site";
import { sideLabels } from "@/db/format";
import type { Tx } from "@/db/client";
import { getDivisionContext } from "@/lib/division";
import { EMPTY_PLAN, type FormatPlan } from "@/engine/plan";
import { Flash } from "@/components/Flash";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/SubmitButton";
import { resetDivisionForm } from "./actions";
import { Builder } from "./Builder";
import { BracketLive, PoolsLive, SwissLive, bracketAlert, swissAlert } from "./live";
import { PoolStandings } from "./PoolStandings";

export const dynamic = "force-dynamic";

export default async function FormatPage({ params, searchParams }: { params: Promise<{ tid: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ tid }, sp] = await Promise.all([params, searchParams]);
  const dctx = await getDivisionContext(Number(tid));
  const v = await getFormatView(Number(tid), dctx.current?.id ?? null);
  if (!v || !v.divisionId) notFound();
  const t = v.tournament;
  const [div] = await db.select().from(divisions).where(eq(divisions.id, v.divisionId));
  const courtRows = v.courts.map((c) => ({ id: c.id, name: c.name }));
  const divTeams = v.teams.map((x) => ({ id: x.id, name: x.name }));
  const seeds = v.teams.filter((x) => x.seed).length;
  const stageIds = v.stages.map((s) => s.id);
  // The first scored match locks the builder; name it so the organizer can find it.
  const [lockMatch] = stageIds.length
    ? await db
        .select({ id: matches.id, number: matches.number, stageId: matches.stageId, status: matches.status })
        .from(matches)
        .where(and(inArray(matches.stageId, stageIds), or(sql`${matches.status} <> 'scheduled'`, sql`jsonb_array_length(${matches.sets}) > 0`)))
        .orderBy(matches.number)
        .limit(1)
    : [];
  const scored = !!lockMatch;
  const templates = (await db.select({ id: formatTemplates.id, name: formatTemplates.name, at: formatTemplates.createdAt }).from(formatTemplates).orderBy(formatTemplates.name)).map((x) => ({
    id: x.id,
    name: x.name,
    savedAt: x.at.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: t.timezone }),
  }));
  const nameOf = (id: number | null) => (id ? (v.allTeams.find((x) => x.id === id)?.name ?? "?") : "Not set");
  const openSides = await db.transaction((tx) => sideLabels(tx as unknown as Tx, t.id));
  const hasStages = v.stages.some((s) => s.type !== "pool") || v.matches.length > 0;

  // Built stages → the plan block they came from, so each stage's panel can show its live controls.
  const built = (div?.formatBuilt ?? null) as FormatPlan | null;
  const blockFor = (s: (typeof v.stages)[number]) => {
    const own = (s.config as { planBlock?: string }).planBlock;
    if (own) return own;
    const kind = s.type === "pool" ? "pools" : s.type;
    return built?.blocks.find((b) => b.kind === kind && b.name === s.name)?.id ?? null;
  };
  const live: Record<string, { node: React.ReactNode; alert?: string }> = {};
  for (const s of v.stages) {
    const id = blockFor(s);
    if (!id || (s.type === "pool" && !v.matches.some((m) => m.stageId === s.id))) continue;
    const hidden = (
      <>
        <input type="hidden" name="tid" value={t.id} />
        <input type="hidden" name="div" value={v.divisionId} />
        <input type="hidden" name="open" value={id} />
      </>
    );
    const props = { s, v, hidden, nameOf, openSides };
    if (s.type === "swiss") live[id] = { node: <SwissLive {...props} />, alert: swissAlert(s, v) };
    else if (s.type === "bracket") live[id] = { node: <BracketLive {...props} />, alert: bracketAlert(s, v) };
    else
      live[id] = {
        node: (
          <div className="flex flex-col gap-6">
            <PoolStandings tid={t.id} />
            <PoolsLive {...props} />
          </div>
        ),
      };
  }
  const alerts = Object.entries(live).filter(([, x]) => x.alert);
  // Stages the current plan doesn't know about (built from an older plan, or before the builder).
  const planIds = new Set(((div?.formatPlan as FormatPlan | null)?.blocks ?? []).map((b) => b.id));
  const orphans = v.stages.filter((s) => {
    const n = v.matches.filter((m) => m.stageId === s.id).length;
    if (s.type === "pool" && n === 0) return false;
    const id = blockFor(s);
    return !id || !planIds.has(id);
  });
  const lockStage = lockMatch ? v.stages.find((s) => s.id === lockMatch.stageId) : undefined;
  const blockName = (id: string) => (div?.formatPlan as FormatPlan | null)?.blocks.find((b) => b.id === id)?.name ?? "Stage";
  const standings = dctx.current ? `/${t.slug}/divisions/${dctx.current.id}` : `/${t.slug}`;

  return (
    <div className="flex flex-col gap-5">
      <Flash ok={sp.ok} error={sp.error} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Tournament Builder</h2>
          <p className="max-w-3xl text-sm text-muted-foreground">
            Lay out the day as rounds. Each round holds stages — pools, a Swiss, or brackets. Click a stage to set it up: who&rsquo;s in it, courts, times, scoring and
            refs. Once it&rsquo;s built, the same panel&rsquo;s <strong>Live</strong> tab runs it: Swiss draws, pool ties, bracket lines.
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <a href={standings} target="_blank" rel="noopener noreferrer">
            Public standings <ExternalLink />
          </a>
        </Button>
      </div>

      {alerts.length > 0 && (
        <Alert variant="warning">
          <TriangleAlert />
          <AlertDescription className="flex flex-col gap-1 text-foreground">
            {alerts.map(([id, x]) => (
              <span key={id} className="flex flex-wrap items-center gap-2">
                <strong>{blockName(id)}:</strong> {x.alert}
                <a href={`/admin/t/${t.id}/format?open=${encodeURIComponent(id)}&tab=live`} className="font-semibold text-link underline-offset-2 hover:underline">
                  Open
                </a>
              </span>
            ))}
          </AlertDescription>
        </Alert>
      )}

      {(orphans.length > 0 || scored) && (orphans.length > 0 || !(div?.formatPlan as FormatPlan | null)?.blocks.length) && (
        <Alert variant="warning">
          <TriangleAlert />
          <AlertDescription className="flex flex-col gap-2 text-foreground">
            {orphans.length > 0 && (
              <p>
                <strong>Built stages that aren&rsquo;t in this plan:</strong>{" "}
                {orphans.map((s) => `${s.name} (${v.matches.filter((m) => m.stageId === s.id).length} matches)`).join(", ")}. The builder can&rsquo;t edit them.
              </p>
            )}
            {lockMatch && (
              <p>
                The builder is locked because match #{lockMatch.number}
                {lockStage ? ` (${lockStage.name})` : ""} is {lockMatch.status === "scheduled" ? "partly scored" : lockMatch.status}.{" "}
                <a href={`/admin/t/${t.id}/scores`} className="font-semibold text-link underline-offset-2 hover:underline">
                  Open Scores
                </a>{" "}
                to clear test scores, or start the division over:
              </p>
            )}
            <form action={resetDivisionForm} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="tid" value={t.id} />
              <input type="hidden" name="div" value={v.divisionId} />
              <label className="flex flex-col gap-1 text-sm">
                <span>
                  Type <strong>RESET</strong> to delete every Swiss, bracket and pool match in this division, scores included
                </span>
                <Input name="confirm" autoComplete="off" className="h-9 w-40 bg-background" aria-label="Type RESET to confirm" />
              </label>
              <SubmitButton variant="outline-destructive" size="sm" pendingText="Resetting…">
                Start division over
              </SubmitButton>
            </form>
          </AlertDescription>
        </Alert>
      )}

      <Builder
        key={JSON.stringify(div?.formatPlan ?? null)}
        tid={t.id}
        divisionId={v.divisionId}
        initial={div?.formatPlan ?? EMPTY_PLAN}
        built={div?.formatBuilt ?? null}
        hasStages={hasStages}
        locked={scored}
        templates={templates}
        lockedBy={lockMatch ? `Match #${lockMatch.number}${lockStage ? ` (${lockStage.name})` : ""}` : null}
        ctx={{ courts: courtRows, teams: divTeams, seeds, defaultMinutes: (await getSiteSettings(db)).defaultMatchMinutes, seedNames: Object.fromEntries(v.teams.filter((x) => x.seed).map((x) => [x.seed!, x.name])) }}
        live={live}
        openBlock={sp.open ?? null}
        openTab={sp.tab === "live" ? "live" : null}
      />
    </div>
  );
}
