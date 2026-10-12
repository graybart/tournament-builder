import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { tournaments } from "@/db/schema";

export const dynamic = "force-dynamic";

// Phase (a) placeholder. The full public event home (find my team, pools, courts, brackets)
// is built in phase (e).
export default async function EventHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [t] = await db.select().from(tournaments).where(eq(tournaments.slug, slug));
  if (!t) notFound();
  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="text-3xl font-bold">{t.name}</h1>
      <p className="mt-1 text-lg">
        {t.startDate}
        {t.endDate !== t.startDate ? ` – ${t.endDate}` : ""} {t.venue && `· ${t.venue}`}
      </p>
      <p className="hint mt-6">Schedules, standings, and brackets will appear here.</p>
    </main>
  );
}
