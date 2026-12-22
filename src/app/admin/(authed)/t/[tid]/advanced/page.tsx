import { notFound, redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db, type Tx } from "@/db/client";
import { fillHubCourts } from "@/db/hub";
import { courts } from "@/db/schema";
import { getTournament } from "@/db/queries";
import { AdvancedPanel } from "./AdvancedPanel";

export const dynamic = "force-dynamic";

export default async function AdvancedPage({ params }: { params: Promise<{ tid: string }> }) {
  const t = await getTournament(Number((await params).tid));
  if (!t) notFound();
  const streams = !!t.settings.streamLinks;
  const scoreboards = !!t.settings.liveScoreboards;
  if (!streams && !scoreboards) redirect(`/admin/t/${t.id}#advanced`);
  await db.transaction((tx) => fillHubCourts(tx as unknown as Tx, t.id));
  const rows = await db.select().from(courts).where(eq(courts.tournamentId, t.id)).orderBy(asc(courts.sortOrder), asc(courts.id));
  return (
    <AdvancedPanel
      tid={t.id}
      slug={t.slug}
      streams={streams}
      scoreboards={scoreboards}
      courts={rows.map((c) => ({ id: c.id, name: c.name, hubCourt: c.hubCourt || null, stream: c.streamUrl, score: c.scoreUrl }))}
    />
  );
}
