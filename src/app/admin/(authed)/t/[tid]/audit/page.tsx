import { notFound } from "next/navigation";
import Link from "next/link";
import { getAuditLog, getScheduleView } from "@/db/queries";
import { formatSets } from "@/engine/score";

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
  const name = new Map(view.teams.map((x) => [x.id, x.name]));
  const tz = view.tournament.timezone;
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "numeric", minute: "2-digit", second: "2-digit" });
  const desc = (x: { sets: { a: number; b: number }[]; status: string }) => `${x.sets.length ? formatSets(x.sets) : "no scores"} (${x.status})`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Score edit log{matchId && log[0] ? ` · M${log[0].number}` : ""}</h2>
        {matchId && (
          <Link href={`/admin/t/${tid}/audit`} className="text-sm font-medium text-darkgold underline">
            Show all matches
          </Link>
        )}
      </div>
      {log.length === 0 ? (
        <p className="card">No score changes yet.</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {log.map(({ a, number, teamAId, teamBId }) => {
            const correction = a.before.status === "final" && a.after.sets.length > 0;
            return (
              <li key={a.id} className={"card flex flex-col gap-1 " + (correction ? "border-buzz" : "")}>
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <Link href={`/admin/t/${tid}/scores/${a.matchId}`} className="font-bold underline-offset-2 hover:underline">
                    M{number}: {teamAId ? name.get(teamAId) : "TBD"} vs {teamBId ? name.get(teamBId) : "TBD"}
                  </Link>
                  <span className="text-navy/70">
                    {fmt.format(a.at)} · {a.actor}
                  </span>
                </div>
                <div className="text-sm">
                  <span className="text-navy/70">{desc(a.before)}</span> → <strong>{desc(a.after)}</strong>
                  {correction && <span className="ml-2 rounded bg-buzz px-2 text-xs font-bold uppercase">Correction</span>}
                </div>
                {a.reason && <div className="text-sm italic">“{a.reason}”</div>}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
