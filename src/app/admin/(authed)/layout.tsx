import Link from "next/link";
import type { Metadata } from "next";
import { LogOut } from "lucide-react";
import { requireAdmin } from "@/lib/session";
import { Button } from "@/components/ui/button";
import { logout } from "../actions";

export const metadata: Metadata = { robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await requireAdmin();
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 bg-header text-header-foreground shadow-md">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4">
          <Link href="/admin" className="flex items-center gap-3 text-base font-bold">
            <span aria-hidden className="flex size-8 items-center justify-center rounded-md bg-gold text-sm font-black text-[#051e39]">
              O
            </span>
            Organizer
          </Link>
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden text-header-foreground/75 sm:inline">Signed in as {session.name}</span>
            <form action={logout}>
              <Button type="submit" variant="ghost" size="sm" className="text-header-foreground hover:bg-white/10 hover:text-header-foreground">
                <LogOut /> Sign out
              </Button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-5">{children}</main>
    </div>
  );
}
