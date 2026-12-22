import Link from "next/link";
import { ClipboardPen } from "lucide-react";
import { AppMark } from "@/components/AppMark";
import { APP_NAME } from "@/lib/brand";

/** Plain page frame for score reporting (no public tab bar): title bar and a narrow column. */
export function ReportShell({ title, sub, right, children }: { title: string; sub?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 bg-header text-header-foreground shadow-md">
        <div className="mx-auto flex h-14 max-w-xl items-center justify-between gap-3 px-4">
          <Link href="/report" className="flex min-w-0 items-center gap-2 font-bold">
            <AppMark className="size-7 text-xs" />
            <span className="min-w-0">
              <span className="block truncate leading-tight">{title}</span>
              <span className="flex items-center gap-1 text-[11px] font-semibold text-header-foreground/60">
                <ClipboardPen className="size-3" /> {APP_NAME} · Score reporting
              </span>
            </span>
          </Link>
          {right}
        </div>
      </header>
      <main className="mx-auto flex max-w-xl flex-col gap-4 px-4 py-5">
        {sub}
        {children}
      </main>
    </div>
  );
}
