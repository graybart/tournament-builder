import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublicSnapshot } from "@/db/public";
import { LiveProvider } from "@/components/public/LiveProvider";
import { PublicNav } from "@/components/public/PublicNav";
import { StaleBanner } from "@/components/public/StaleBanner";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const snap = await getPublicSnapshot((await params).slug);
  return snap
    ? { title: { default: snap.tournament.name, template: `%s · ${snap.tournament.name}` }, description: `Schedules, standings and brackets for ${snap.tournament.name}.` }
    : {};
}

export default async function PublicLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const snap = await getPublicSnapshot((await params).slug);
  if (!snap) notFound();
  return (
    <LiveProvider initial={snap}>
      <StaleBanner />
      <PublicNav slug={snap.tournament.slug} name={snap.tournament.name} />
      <main className="mx-auto max-w-3xl px-4 py-5">{children}</main>
    </LiveProvider>
  );
}
