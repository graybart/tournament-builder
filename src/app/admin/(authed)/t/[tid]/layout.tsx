import Link from "next/link";
import { ArrowLeft, ExternalLink, Lock } from "lucide-react";
import { setActiveTournament } from "../../../actions";
import { SubmitButton } from "@/components/SubmitButton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { notFound } from "next/navigation";
import { getTournament } from "@/db/queries";
import { requireAdmin } from "@/lib/session";
import { AdminTabs } from "@/components/AdminTabs";
import { AdminNotifications } from "@/components/admin/Notifications";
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
  await requireAdmin(t.id);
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
      <Link href="/admin" className="mb-1 inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-link underline-offset-2 hover:underline">
        <ArrowLeft className="size-4" /> All tournaments
      </Link>
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="min-w-0 basis-full text-2xl leading-tight font-bold tracking-tight sm:flex-1 sm:basis-auto">{t.name}</h1>
        {t.isActive && <Badge variant="success">LIVE</Badge>}
        <form action={setActiveTournament}>
          <input type="hidden" name="id" value={t.id} />
          <input type="hidden" name="live" value={t.isActive ? "0" : "1"} />
          <input type="hidden" name="back" value={`/admin/t/${t.id}`} />
          <SubmitButton variant={t.isActive ? "ghost" : "outline"} size="sm" pendingText="Saving…">
            {t.isActive ? "Take off home page" : "Make live"}
          </SubmitButton>
        </form>
        <AdminNotifications tid={t.id} />
        <Button asChild variant="outline" size="sm">
          <Link href={`/${t.slug}`} target="_blank">
            Public site <ExternalLink />
          </Link>
        </Button>
      </div>
      {t.settings.locked && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-warning bg-warning/15 px-3 py-2 text-sm">
          <Lock className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">
            <strong>Locked for event day.</strong> The schedule, format and teams can&rsquo;t change; scores, Swiss draws, bracket lines and scoreboard overrides still work.
          </span>
          <Link href={`/admin/t/${t.id}#lock`} className="font-semibold text-link underline-offset-2 hover:underline">
            Unlock in Settings
          </Link>
        </div>
      )}
      <AdminTabs tid={t.id} advanced={!!(t.settings.streamLinks || t.settings.liveScoreboards)} />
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
