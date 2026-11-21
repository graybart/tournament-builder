import Link from "next/link";
import { notFound } from "next/navigation";
import { getTournament } from "@/db/queries";
import { AdminTabs } from "@/components/AdminTabs";
import { DivisionSwitcher } from "@/components/DivisionSwitcher";
import { divisionCode, getDivisionContext } from "@/lib/division";
import { db } from "@/db/client";
import { teams } from "@/db/schema";
import { eq, sql } from "drizzle-orm";

export default async function TournamentLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ tid: string }>;
}) {
  const tid = Number((await params).tid);
  const t = Number.isInteger(tid) ? await getTournament(tid) : null;
  if (!t) notFound();
  const ctx = await getDivisionContext(t.id);
  const counts = ctx.multi
    ? await db
        .select({ div: teams.divisionId, n: sql<number>`count(*)::int` })
        .from(teams)
        .where(eq(teams.tournamentId, t.id))
        .groupBy(teams.divisionId)
    : [];
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="min-w-0 flex-1 text-2xl font-bold leading-tight">{t.name}</h1>
        {t.isActive ? (
          <span className="rounded-full bg-lawn px-3 py-1 text-xs font-bold text-white">ACTIVE</span>
        ) : (
          <Link href="/admin" className="text-sm font-medium text-darkgold underline">
            Not active on public site
          </Link>
        )}
        <Link href={`/${t.slug}`} target="_blank" className="text-sm font-semibold text-darkgold underline">
          Public site ↗
        </Link>
      </div>
      <AdminTabs tid={t.id} />
      {ctx.multi && ctx.divisions.length > 0 && (
        <DivisionSwitcher
          tid={t.id}
          currentId={ctx.current?.id ?? null}
          divisions={ctx.divisions.map((d) => ({
            id: d.id,
            label: divisionCode(d),
            teams: counts.find((c) => c.div === d.id)?.n ?? 0,
          }))}
        />
      )}
      {children}
    </>
  );
}
