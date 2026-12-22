import type { Metadata } from "next";
import { getPublicSnapshot } from "@/db/public";
import { MatchView } from "@/components/public/MatchView";

type P = { params: Promise<{ slug: string; matchId: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { slug, matchId } = await params;
  const snap = await getPublicSnapshot(slug);
  const m = snap?.matches.find((x) => x.id === Number(matchId));
  return { title: m ? `Match ${m.number}` : "Match" };
}

export default async function Page({ params }: P) {
  return <MatchView matchId={Number((await params).matchId)} />;
}
