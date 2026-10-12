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
      <header className="bg-navy text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <Link href="/admin" className="text-lg font-bold">
            Organizer
          </Link>
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden sm:inline">Signed in as {session.name}</span>
            <form action={logout}>
              <button className="btn btn-sm border-2 border-white/60 text-white hover:bg-white/10">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
    </div>
  );
}
