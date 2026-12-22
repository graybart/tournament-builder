import Link from "next/link";
import type { Metadata } from "next";
import { LogOut, UserRound, Users } from "lucide-react";
import { isSiteAdmin } from "@/db/accounts";
import { AppMark } from "@/components/AppMark";
import { APP_ICON, APP_NAME } from "@/lib/brand";
import { requireAdmin } from "@/lib/session";
import { Button } from "@/components/ui/button";
import { logout } from "../actions";

export const metadata: Metadata = { title: { default: APP_NAME, template: `%s · ${APP_NAME}` }, icons: { icon: APP_ICON }, robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await requireAdmin();
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 bg-header text-header-foreground shadow-md">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4">
          <Link href="/admin" className="flex min-w-0 items-center gap-3 text-base font-bold">
            <AppMark />
            <span className="truncate">{APP_NAME}</span>
          </Link>
          <div className="flex items-center gap-1 text-sm sm:gap-2">
            {isSiteAdmin(session.account) && (
              <Button asChild variant="ghost" size="sm" className="text-header-foreground hover:bg-white/10 hover:text-header-foreground">
                <Link href="/admin/accounts">
                  <Users /> <span className="hidden sm:inline">Accounts</span>
                </Link>
              </Button>
            )}
            <Button asChild variant="ghost" size="sm" className="text-header-foreground hover:bg-white/10 hover:text-header-foreground">
              <Link href="/admin/me" title="My account">
                <UserRound /> <span className="hidden max-w-32 truncate sm:inline">{session.name}</span>
              </Link>
            </Button>
            <form action={logout}>
              <Button type="submit" variant="ghost" size="sm" className="text-header-foreground hover:bg-white/10 hover:text-header-foreground">
                <LogOut /> <span className="hidden sm:inline">Sign out</span>
              </Button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-5">{children}</main>
    </div>
  );
}
