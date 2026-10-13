import type { Metadata } from "next";
import { getPublicSnapshot } from "@/db/public";
import { BracketStageView } from "@/components/public/BracketsView";

type P = { params: Promise<{ slug: string; stageId: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { slug, stageId } = await params;
  const snap = await getPublicSnapshot(slug);
  return { title: snap?.stages.find((s) => s.id === Number(stageId))?.name ?? "Bracket" };
}

export default async function Page({ params }: P) {
  return <BracketStageView stageId={Number((await params).stageId)} />;
}
