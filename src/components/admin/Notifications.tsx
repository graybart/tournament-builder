"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Bell, BellRing, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { dismissAlertAction } from "@/app/admin/(authed)/t/[tid]/advanced/hub/actions";

export interface AlertItem {
  key: string;
  kind: string;
  courtId: number | null;
  matchId: number | null;
  message: string;
  createdAt: string;
  href: string;
  tone: "problem" | "todo";
}

const LINK_TEXT: Record<string, string> = {
  confirm: "Confirm result",
  unconfirmed: "Confirm result",
  swiss_ready: "Draw round",
  swiss_draft: "Publish draw",
  overdue: "Report score",
  idle: "Open Scores",
  report: "Review report",
};


/**
 * The admin notification bell: anything in the tournament that needs the director. Scoreboard
 * problems, Swiss rounds to draw, overdue matches, idle courts… Polls every 5 s and pops a toast
 * for each new one, with a link to deal with it.
 */
export function AdminNotifications({ tid }: { tid: number }) {
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const seen = useRef<Set<string> | null>(null);
  const [, start] = useTransition();
  const keyOf = (a: AlertItem) => a.key;

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      if (document.visibilityState === "visible") {
        try {
          const r = await fetch(`/api/admin/t/${tid}/alerts`, { cache: "no-store" });
          if (r.ok) {
            const { alerts: next } = (await r.json()) as { alerts: AlertItem[] };
            if (stop) return;
            // Toast what's new since the last poll (not everything on first load).
            if (seen.current)
              for (const a of next)
                if (!seen.current.has(keyOf(a)))
                  (a.tone === "problem" ? toast.warning : toast.info)(a.message, { duration: 15_000, action: { label: LINK_TEXT[a.kind] ?? "Fix", onClick: () => (window.location.href = a.href) } });
            seen.current = new Set(next.map(keyOf));
            setAlerts(next);
          }
        } catch {}
      }
      if (!stop) timer = setTimeout(poll, 5000);
    }
    void poll();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tid]);

  const problems = alerts.filter((a) => a.tone === "problem").length;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Notifications: ${alerts.length}`} className={cn("relative text-foreground", problems > 0 && "border-warning")}>
          {alerts.length ? <BellRing /> : <Bell />}
          {alerts.length > 0 && (
            <span className={cn("rounded-full px-1.5 text-xs font-bold tabular-nums", problems ? "bg-warning text-warning-foreground" : "bg-live text-live-foreground")}>{alerts.length}</span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(26rem,calc(100vw-2rem))] p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="text-sm font-bold">Notifications</span>
        </div>
        {alerts.length === 0 ? (
          <p className="px-3 py-4 text-sm text-muted-foreground">Nothing needs attention.</p>
        ) : (
          <ul className="max-h-96 divide-y overflow-y-auto">
            {alerts.map((a) => (
              <li key={keyOf(a)} className="flex items-start gap-2 px-3 py-2.5 text-sm">
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", a.tone === "todo" ? "bg-live" : "bg-warning")} aria-hidden />
                <span className="min-w-0 flex-1">
                  {a.message}
                  <span className="mt-0.5 flex gap-3 text-xs text-muted-foreground">
                    {new Date(a.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                    <Link href={a.href} className="font-semibold text-link underline-offset-2 hover:underline">
                      {LINK_TEXT[a.kind] ?? "Fix"}
                    </Link>
                  </span>
                </span>
                {a.kind !== "report" && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Dismiss"
                    onClick={() =>
                      start(async () => {
                        const r = await dismissAlertAction(tid, a.key);
                        if (r.ok) setAlerts((xs) => xs.filter((x) => x !== a));
                        else toast.error(r.message);
                      })
                    }
                  >
                    <X />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
