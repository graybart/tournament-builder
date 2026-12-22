import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublicSnapshot } from "@/db/public";
import { iconVersion } from "@/lib/tournamentIcon";
import { LiveProvider } from "@/components/public/LiveProvider";
import { PublicHeader, TabBar } from "@/components/public/PublicNav";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const snap = await getPublicSnapshot((await params).slug);
  return snap
    ? {
        title: { default: snap.tournament.name, template: `%s · ${snap.tournament.name}` },
        description: `Schedules, standings and brackets for ${snap.tournament.name}.`,
        // The tournament's own icon: its logo, else its letter tile.
        icons: { icon: snap.tournament.logoUrl || `/${snap.tournament.slug}/favicon.svg?v=${iconVersion(snap.tournament.name)}` },
      }
    : {};
}

export default async function PublicLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const snap = await getPublicSnapshot((await params).slug);
  if (!snap) notFound();
  return (
    <LiveProvider initial={snap}>
      <PublicHeader />
      <main className="mx-auto w-full max-w-5xl px-4 pt-4 pb-28">{children}</main>
      <TabBar />
    </LiveProvider>
  );
}
