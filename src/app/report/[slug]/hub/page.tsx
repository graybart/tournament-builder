import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { tournaments } from "@/db/schema";
import { apiHubRunner } from "@/lib/apiAuth";
import { currentAccount } from "@/lib/session";
import { canAdmin, isAdminRole } from "@/db/accounts";
import { HubConsole } from "@/app/admin/(authed)/t/[tid]/advanced/hub/HubConsole";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Live scoring hub", robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * The hub for scorers: keeps the USB scoreboard hub connected and forwards court scores. Admins get
 * the full hub page in Admin; this one can't override or confirm anything.
 */
export default async function ScorerHubPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [t] = await db.select().from(tournaments).where(eq(tournaments.slug, slug));
  if (!t) notFound();
  const me = await currentAccount();
  if (!me) redirect(`/admin/login?next=${encodeURIComponent(`/report/${slug}/hub`)}`);
  // Admins use the full page.
  if (isAdminRole(me.account) && (await canAdmin(me.account, t.id))) redirect(`/admin/t/${t.id}/advanced/hub`);
  const ok = await apiHubRunner(t.id);
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 bg-header text-header-foreground shadow-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
          <span className="truncate font-bold">{t.name} · Live scoring hub</span>
          <span className="text-sm text-header-foreground/75">{me.account.name}</span>
        </div>
      </header>
      <main className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-5">
        {ok ? (
          <>
            <p className="max-w-3xl text-sm text-muted-foreground">
              Connect the USB hub and leave this page open. Court scores go to the scorer&rsquo;s table and the public site as they come in. Admins confirm each result.
            </p>
            <HubConsole tid={t.id} runner />
          </>
        ) : (
          <Card className="items-center gap-3 p-6 text-center text-sm text-muted-foreground">
            {!t.settings.liveScoreboards ? "Live scoreboards are off for this tournament." : "Your account can’t run the hub for this tournament. Ask an admin to turn on “Scorers can run the hub”."}
            <Button asChild variant="outline" size="sm">
              <Link href={`/report/${slug}`}>Report scores instead</Link>
            </Button>
          </Card>
        )}
      </main>
    </div>
  );
}
