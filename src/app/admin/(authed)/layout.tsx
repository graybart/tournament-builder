import Link from "next/link";
import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { logout } from "../actions";

export const metadata: Metadata = { robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await requireAdmin();
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 bg-navy text-white shadow-md">
        <div className="mx-auto flex min-h-14 max-w-5xl items-center justify-between gap-3 px-4">
          <Link href="/admin" className="flex items-center gap-3 text-base font-bold">
            <span aria-hidden className="flex size-8 items-center justify-center rounded bg-gold text-sm font-black text-navy">
              O
            </span>
            Organizer
          </Link>
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden text-white/80 sm:inline">Signed in as {session.name}</span>
            <form action={logout}>
              <button className="btn btn-sm border border-white/40 text-white hover:bg-white/10">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-5">{children}</main>
    </div>
  );
}
