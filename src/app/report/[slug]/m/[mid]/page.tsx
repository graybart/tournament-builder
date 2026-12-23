import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { ChevronLeft } from "lucide-react";
import { db } from "@/db/client";
import { tournaments } from "@/db/schema";
import { matchForReport } from "@/db/reportMatch";
import { needsApproval } from "@/db/reports";
import { currentReporter } from "@/lib/reporter";
import { ReportShell } from "@/components/report/ReportShell";
import { MatchReport } from "@/components/report/MatchReport";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Report a score", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function ReportMatchPage({ params }: { params: Promise<{ slug: string; mid: string }> }) {
  const { slug, mid } = await params;
  const [t] = await db.select().from(tournaments).where(eq(tournaments.slug, slug));
  if (!t) notFound();
  const who = await currentReporter(t);
  if (!who) redirect(`/report/${slug}`);
  const m = await matchForReport(t.id, Number(mid));
  if (!m) notFound();
  return (
    <ReportShell title={t.name}>
      <Button asChild variant="ghost" size="sm" className="-mb-2 -ml-2 self-start text-muted-foreground">
        <Link href={`/report/${slug}`}>
          <ChevronLeft /> All matches
        </Link>
      </Button>
      <MatchReport m={m} target={{ kind: "session", slug, matchId: m.id }} approval={needsApproval(t.settings.reporting, who.via)} reporterName={who.name} />
    </ReportShell>
  );
}
