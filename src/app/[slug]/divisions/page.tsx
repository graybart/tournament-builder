import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getPublicSnapshot } from "@/db/public";
import { DivisionsList } from "@/components/public/DivisionView";

export const metadata: Metadata = { title: "Divisions" };

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const snap = await getPublicSnapshot(slug);
  // One division: skip the list.
  if (snap && snap.divisions.length === 1) redirect(`/${slug}/divisions/${snap.divisions[0]!.id}`);
  return <DivisionsList />;
}
