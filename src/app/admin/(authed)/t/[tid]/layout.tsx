import Link from "next/link";
import { notFound } from "next/navigation";
import { getTournament } from "@/db/queries";
import { AdminTabs } from "@/components/AdminTabs";

export default async function TournamentLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ tid: string }>;
}) {
  const tid = Number((await params).tid);
  const t = Number.isInteger(tid) ? await getTournament(tid) : null;
  if (!t) notFound();
  return (
    <>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-bold">{t.name}</h1>
        {t.isActive ? (
          <span className="rounded-full bg-lawn px-3 py-1 text-sm font-semibold text-white">Active</span>
        ) : (
          <Link href="/admin" className="text-sm font-medium text-darkgold underline">
            Not active on public site
          </Link>
        )}
      </div>
      <AdminTabs tid={t.id} />
      {children}
    </>
  );
}
