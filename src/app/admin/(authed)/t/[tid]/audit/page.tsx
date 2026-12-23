import { notFound } from "next/navigation";
import { reportingOf } from "@/lib/reporting";
import Link from "next/link";
import { getAuditLog, getScheduleView } from "@/db/queries";
import { formatSets } from "@/engine/score";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SubNav } from "@/components/admin/SubNav";

export const dynamic = "force-dynamic";

export default async function AuditPage({
  params,
  searchParams,
}: {
  params: Promise<{ tid: string }>;
  searchParams: Promise<{ match?: string }>;
}) {
  const [{ tid }, sp] = await Promise.all([params, searchParams]);
  const view = await getScheduleView(Number(tid));
  if (!view) notFound();
  const matchId = sp.match ? Number(sp.match) : undefined;
  const log = await getAuditLog(view.tournament.id, matchId);
  // From the schedule, so a match with no edits yet still gets its number in the title.
  const matchNumber = matchId ? (view.matches.find((m) => m.id === matchId)?.number ?? log[0]?.number) : undefined;
  const name = new Map(view.teams.map((x) => [x.id, x.name]));
  const tz = view.tournament.timezone;
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "numeric", minute: "2-digit", second: "2-digit" });
  const desc = (x: { sets: { a: number; b: number }[]; status: string }) => `${x.sets.length ? formatSets(x.sets) : "no scores"} (${x.status})`;

  return (
    <div className="flex flex-col gap-4">
      <SubNav
        items={[
          { href: `/admin/t/${view.tournament.id}/scores`, label: "Matches" },
          { href: `/admin/t/${view.tournament.id}/audit`, label: "Log" },
          ...(reportingOf(view.tournament.settings.reporting).mode === "links" ? [{ href: `/admin/t/${view.tournament.id}/scores/links`, label: "Match links" }] : []),
        ]}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Score edit log{matchNumber ? ` · M${matchNumber}` : ""}</h2>
        {matchId && (
          <Button asChild variant="link" size="sm">
            <Link href={`/admin/t/${tid}/audit`}>Show all matches</Link>
          </Button>
        )}
      </div>
      {log.length === 0 ? (
        <Card className="items-center p-8 text-muted-foreground">No score changes yet.</Card>
      ) : (
        <ol className="flex flex-col gap-2">
          {log.map(({ a, number, teamAId, teamBId }) => {
            const correction = a.before.status === "final" && a.after.sets.length > 0;
            return (
              <li key={a.id}>
                <Card className={cn("gap-1 px-4 py-3", correction && "border-warning")}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                    <Link href={`/admin/t/${tid}/scores?match=${a.matchId}`} className="font-bold underline-offset-2 hover:underline">
                      M{number}: {teamAId ? name.get(teamAId) : "Not set"} vs {teamBId ? name.get(teamBId) : "Not set"}
                    </Link>
                    <span className="text-muted-foreground">
                      {fmt.format(a.at)} · {a.actor}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 text-sm">
                    <span className="text-muted-foreground">{desc(a.before)}</span>
                    <ArrowRight className="size-3.5 text-muted-foreground" />
                    <strong>{desc(a.after)}</strong>
                    {correction && <Badge variant="warning">CORRECTION</Badge>}
                  </div>
                  {a.reason && <div className="text-sm italic">“{a.reason}”</div>}
                </Card>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
