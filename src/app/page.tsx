import Link from "next/link";
import { redirect } from "next/navigation";
import { getActiveTournament } from "@/db/queries";

export const dynamic = "force-dynamic";

export default async function Home() {
  const t = await getActiveTournament();
  if (t) redirect(`/${t.slug}`);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-4">
      <h1 className="text-2xl font-bold">No tournament is live right now</h1>
      <p>Check back on event day.</p>
      <Link href="/admin" className="text-sm font-medium text-darkgold underline">
        Organizer sign in
      </Link>
    </main>
  );
}
