import { redirect } from "next/navigation";

/** Moved to the home page. */
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  redirect(`/${(await params).slug}`);
}
