import { redirect } from "next/navigation";

// Older link: pools now live under Divisions.
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  redirect(`/${(await params).slug}/divisions`);
}
