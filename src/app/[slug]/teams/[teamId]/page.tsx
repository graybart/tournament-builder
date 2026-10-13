import type { Metadata } from "next";
import { getPublicSnapshot } from "@/db/public";
import { TeamView } from "@/components/public/TeamView";

type P = { params: Promise<{ slug: string; teamId: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { slug, teamId } = await params;
  const snap = await getPublicSnapshot(slug);
  return { title: snap?.teams.find((t) => t.id === Number(teamId))?.name ?? "Team" };
}

export default async function Page({ params }: P) {
  return <TeamView teamId={Number((await params).teamId)} />;
}
