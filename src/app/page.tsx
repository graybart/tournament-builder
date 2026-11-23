import Link from "next/link";
import { redirect } from "next/navigation";
import { Lock, Volleyball } from "lucide-react";
import { getActiveTournament } from "@/db/queries";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

export default async function Home() {
  const t = await getActiveTournament();
  if (t) redirect(`/${t.slug}`);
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
