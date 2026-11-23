import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { courts } from "@/db/schema";
import { getTournament } from "@/db/queries";
import { BoardsPanel } from "./BoardsPanel";

export const dynamic = "force-dynamic";

export default async function BoardsPage({ params }: { params: Promise<{ tid: string }> }) {
  const t = await getTournament(Number((await params).tid));
  if (!t) notFound();
  const rows = await db.select().from(courts).where(eq(courts.tournamentId, t.id)).orderBy(asc(courts.sortOrder), asc(courts.id));
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3000"}`;
  return <BoardsPanel tid={t.id} slug={t.slug} endpoint={`${origin}/api/scoreboard`} courts={rows.map((c) => ({ id: c.id, name: c.name, key: c.boardKey }))} />;
}
