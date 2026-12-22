import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { db, type Tx } from "@/db/client";
import { tournaments } from "@/db/schema";
import { matchByToken } from "@/db/reports";
import { matchForReport } from "@/db/reportMatch";
import { ReportShell } from "@/components/report/ReportShell";
import { MatchReport } from "@/components/report/MatchReport";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = { title: "Report a score", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

/** A match's own score link (the QR code on its score sheet). Whoever has the link can report that one match. */
export default async function LinkReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const hit = await db.transaction((tx) => matchByToken(tx as unknown as Tx, token));
  const m = hit ? await matchForReport(hit.tournamentId, hit.matchId) : null;
  if (!hit || !m) {
    return (
      <ReportShell title="Report a score">
        <Card className="p-6 text-center text-sm text-muted-foreground">This score link doesn’t work. It may have been replaced; ask the scorer’s table.</Card>
      </ReportShell>
    );
  }
  const [t] = await db.select({ name: tournaments.name, settings: tournaments.settings }).from(tournaments).where(eq(tournaments.id, hit.tournamentId));
  return (
    <ReportShell title={t!.name}>
      <MatchReport m={m} target={{ kind: "link", token }} approval={!!t!.settings.reporting?.approval} />
    </ReportShell>
  );
}
