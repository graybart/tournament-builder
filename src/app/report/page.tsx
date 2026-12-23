import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { ChevronRight } from "lucide-react";
import { db } from "@/db/client";
import { tournaments } from "@/db/schema";
import { currentAccount } from "@/lib/session";
import { reportingOf } from "@/lib/reporting";
import { ReportShell } from "@/components/report/ReportShell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Report scores", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Report scores: scorers go straight to their tournament; others pick a live one. */
export default async function ReportIndex() {
  const me = await currentAccount();
  if ((me?.account.role === "scorer" || me?.account.role === "hub") && me.account.tournamentId) {
    const [t] = await db.select({ slug: tournaments.slug }).from(tournaments).where(eq(tournaments.id, me.account.tournamentId));
    if (t) redirect(`/report/${t.slug}${me.account.role === "hub" ? "/hub" : ""}`);
  }
  const live = (await db.select({ slug: tournaments.slug, name: tournaments.name, settings: tournaments.settings }).from(tournaments).where(eq(tournaments.isActive, true))).filter(
    (t) => reportingOf(t.settings.reporting).mode !== "links",
  );
  return (
    <ReportShell title="Report scores">
      {live.length ? (
        <ul className="flex flex-col gap-2">
          {live.map((t) => (
            <li key={t.slug}>
              <Link href={`/report/${t.slug}`} className="flex min-h-14 items-center justify-between rounded-xl border bg-card px-4 font-semibold shadow-xs hover:bg-accent">
                {t.name} <ChevronRight className="size-4 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Card className="items-center p-6 text-center text-sm text-muted-foreground">No tournament is taking reported scores right now.</Card>
      )}
      <Button asChild variant="ghost" size="sm" className="self-center text-muted-foreground">
        <Link href="/admin/login?next=/report">Sign in with an account</Link>
      </Button>
    </ReportShell>
  );
}
