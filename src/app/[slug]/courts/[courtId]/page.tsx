import type { Metadata } from "next";
import { getPublicSnapshot } from "@/db/public";
import { CourtView } from "@/components/public/CourtsView";

type P = { params: Promise<{ slug: string; courtId: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { slug, courtId } = await params;
  const snap = await getPublicSnapshot(slug);
  return { title: snap?.courts.find((c) => c.id === Number(courtId))?.name ?? "Court" };
}

export default async function Page({ params }: P) {
  return <CourtView courtId={Number((await params).courtId)} />;
}
