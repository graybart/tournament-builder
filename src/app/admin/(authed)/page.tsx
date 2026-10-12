import Link from "next/link";
import { listTournaments } from "@/db/queries";
import { setActiveTournament } from "../actions";
import { Flash, type FlashParams } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";

export default async function AdminHome({ searchParams }: { searchParams: FlashParams }) {
  const [list, sp] = await Promise.all([listTournaments(), searchParams]);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Tournaments</h1>
        <Link href="/admin/new" className="btn-primary">
          + New tournament
        </Link>
      </div>
      <Flash ok={sp.ok} error={sp.error} />
      {list.length === 0 ? (
        <p className="card">No tournaments yet. Create one to get started.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((t) => (
            <li key={t.id} className="card flex flex-wrap items-center justify-between gap-3">
              <div>
                <Link href={`/admin/t/${t.id}`} className="text-lg font-semibold underline-offset-4 hover:underline">
                  {t.name}
                </Link>
                <div className="hint">
                  {t.startDate}
                  {t.endDate !== t.startDate ? ` – ${t.endDate}` : ""} {t.venue ? `· ${t.venue}` : ""}
                </div>
              </div>
              {t.isActive ? (
                <span className="rounded-full bg-lawn px-3 py-1 text-sm font-semibold text-white">Active on public site</span>
              ) : (
                <form action={setActiveTournament}>
                  <input type="hidden" name="id" value={t.id} />
                  <SubmitButton className="btn-secondary btn-sm" pendingText="…">
                    Make active
                  </SubmitButton>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
