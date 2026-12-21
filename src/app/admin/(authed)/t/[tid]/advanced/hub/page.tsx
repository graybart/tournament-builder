import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { getTournament } from "@/db/queries";
import { Button } from "@/components/ui/button";
import { HubConsole } from "./HubConsole";

export const dynamic = "force-dynamic";

/** The scorer's-desk page: reads the USB scoreboard hub and sends court scores to the server. */
export default async function HubPage({ params }: { params: Promise<{ tid: string }> }) {
  const t = await getTournament(Number((await params).tid));
  if (!t) notFound();
  if (!t.settings.liveScoreboards) redirect(`/admin/t/${t.id}#advanced`);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground">
            <Link href={`/admin/t/${t.id}/advanced`}>
              <ChevronLeft /> Advanced Features
            </Link>
          </Button>
          <h2 className="text-xl font-bold">Live scoring hub</h2>
          <p className="max-w-3xl text-sm text-muted-foreground">
            Each court&rsquo;s scoreboard sends its score to the hub; this page passes it on. The app works out sets from the score history (it doesn&rsquo;t trust the
            console&rsquo;s set buttons), flags scorer mistakes, and asks you to confirm each result. Nothing is finalized without you.
          </p>
        </div>
      </div>
      <HubConsole tid={t.id} />
    </div>
  );
}
