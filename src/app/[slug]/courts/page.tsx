import { redirect } from "next/navigation";

// Older link: the court list is now the Grid.
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  redirect(`/${(await params).slug}/grid`);
}
