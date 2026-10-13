import type { Metadata } from "next";
import { getPublicSnapshot } from "@/db/public";
import { PoolView } from "@/components/public/PoolsView";

type P = { params: Promise<{ slug: string; poolId: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { slug, poolId } = await params;
  const snap = await getPublicSnapshot(slug);
  return { title: snap?.pools.find((p) => p.id === Number(poolId))?.name ?? "Pool" };
}

export default async function Page({ params }: P) {
  return <PoolView poolId={Number((await params).poolId)} />;
}
