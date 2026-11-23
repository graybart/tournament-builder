import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarDays, ChevronRight, Lock, MapPin, Volleyball } from "lucide-react";
import { getLiveTournaments } from "@/db/queries";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export const dynamic = "force-dynamic";

/** One live tournament: go straight to it. Several: pick one. None: a placeholder. */
export default async function Home() {
  const live = await getLiveTournaments();
  if (live.length === 1) redirect(`/${live[0]!.slug}`);
  if (live.length > 1) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col gap-4 px-4 py-10">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-full bg-gold-soft">
            <Volleyball className="size-5 text-gold-ink" />
          </span>
          <h1 className="text-2xl font-bold tracking-tight">Live tournaments</h1>
        </div>
        <ul className="flex flex-col gap-3">
          {live.map((t) => (
            <li key={t.id}>
              <Card className="px-4 py-3">
                <Link href={`/${t.slug}`} className="group flex items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block text-lg font-bold group-hover:underline">{t.name}</span>
                    <span className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <CalendarDays className="size-3.5" />
                        {t.startDate}
                        {t.endDate !== t.startDate ? ` – ${t.endDate}` : ""}
                      </span>
                      {t.venue && (
                        <span className="flex items-center gap-1">
                          <MapPin className="size-3.5" />
                          {t.venue}
                        </span>
                      )}
                    </span>
                  </span>
                  <ChevronRight className="size-5 text-muted-foreground" />
                </Link>
              </Card>
            </li>
          ))}
        </ul>
        <Button asChild variant="ghost" size="sm" className="self-center text-muted-foreground">
          <Link href="/admin">
            <Lock /> Organizer sign in
          </Link>
        </Button>
      </main>
    );
  }
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 px-4 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-gold-soft">
        <Volleyball className="size-7 text-gold-ink" />
      </span>
      <h1 className="text-2xl font-bold tracking-tight">No tournament is live right now</h1>
      <p className="text-muted-foreground">Check back on event day.</p>
      <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
        <Link href="/admin">
          <Lock /> Organizer sign in
        </Link>
      </Button>
    </main>
  );
}
