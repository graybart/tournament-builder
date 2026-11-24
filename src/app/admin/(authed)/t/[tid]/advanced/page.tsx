import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db/client";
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
  const rows = await db.select().from(courts).where(eq(courts.tournamentId, t.id)).orderBy(asc(courts.sortOrder), asc(courts.id));
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3000"}`;
  return (
    <AdvancedPanel
      tid={t.id}
      slug={t.slug}
      endpoint={`${origin}/api/scoreboard`}
      streams={streams}
      scoreboards={scoreboards}
      courts={rows.map((c) => ({ id: c.id, name: c.name, key: c.boardKey, stream: c.streamUrl, score: c.scoreUrl }))}
    />
  );
}
