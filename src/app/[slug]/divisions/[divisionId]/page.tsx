import type { Metadata } from "next";
import { getPublicSnapshot } from "@/db/public";
import { DivisionView } from "@/components/public/DivisionView";

type P = { params: Promise<{ slug: string; divisionId: string }>; searchParams: Promise<{ tab?: string; round?: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { slug, divisionId } = await params;
  const snap = await getPublicSnapshot(slug);
  const d = snap?.divisions.find((x) => x.id === Number(divisionId));
  return { title: snap && snap.divisions.length > 1 && d ? d.name : "Schedule" };
}

export default async function Page({ params, searchParams }: P) {
  const [{ divisionId }, sp] = await Promise.all([params, searchParams]);
  const round = sp.round !== undefined && /^\d+$/.test(sp.round) ? Number(sp.round) : undefined;
  return <DivisionView key={divisionId} divisionId={Number(divisionId)} initialTab={sp.tab} initialRound={round} />;
}
