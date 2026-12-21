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
  id: number | null;
  kind: string;
  courtId: number | null;
  matchId: number | null;
  message: string;
  createdAt: string;
}

/** Problems worth a pop-up when they appear (the confirm prompt is quieter). */
const LOUD = new Set(["not_reset", "midset_reset", "set_number", "sets_won", "after_match", "unconfirmed", "unmapped", "silent"]);

/**
 * The admin notification bell: scoreboard problems on any court (points reset without SET +1, a
 * match that started before the last one was confirmed, a court gone quiet…). Polls every 5 s and
 * pops a toast for each new problem, with a link to fix it on the Hub page.
 */
export function CourtAlerts({ tid }: { tid: number }) {
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const seen = useRef<Set<string> | null>(null);
  const [, start] = useTransition();
  const hub = `/admin/t/${tid}/advanced/hub`;
  const keyOf = (a: AlertItem) => `${a.id ?? a.kind}:${a.courtId}:${a.matchId}:${a.createdAt}`;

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
                if (!seen.current.has(keyOf(a)) && LOUD.has(a.kind))
                  toast.warning(a.message, { duration: 15_000, action: { label: "Fix", onClick: () => (window.location.href = `${hub}#court-${a.courtId ?? ""}`) } });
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

  const problems = alerts.filter((a) => a.kind !== "confirm").length;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Scoreboard notifications: ${alerts.length}`} className={cn("relative", problems > 0 && "border-warning text-warning-foreground")}>
          {alerts.length ? <BellRing /> : <Bell />}
          {alerts.length > 0 && (
            <span className={cn("rounded-full px-1.5 text-xs font-bold tabular-nums", problems ? "bg-warning text-warning-foreground" : "bg-live text-live-foreground")}>{alerts.length}</span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(26rem,calc(100vw-2rem))] p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="text-sm font-bold">Scoreboard notifications</span>
          <Link href={hub} className="text-sm font-semibold text-link underline-offset-2 hover:underline">
            Open Hub
          </Link>
        </div>
        {alerts.length === 0 ? (
          <p className="px-3 py-4 text-sm text-muted-foreground">Nothing needs attention.</p>
        ) : (
          <ul className="max-h-96 divide-y overflow-y-auto">
            {alerts.map((a) => (
              <li key={keyOf(a)} className="flex items-start gap-2 px-3 py-2.5 text-sm">
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", a.kind === "confirm" ? "bg-live" : "bg-warning")} aria-hidden />
                <span className="min-w-0 flex-1">
                  {a.message}
                  <span className="mt-0.5 flex gap-3 text-xs text-muted-foreground">
                    {new Date(a.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                    <Link href={`${hub}#court-${a.courtId ?? ""}`} className="font-semibold text-link underline-offset-2 hover:underline">
                      {a.kind === "confirm" || a.kind === "unconfirmed" ? "Confirm result" : "Fix"}
                    </Link>
                  </span>
                </span>
                {a.id !== null && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Dismiss"
                    onClick={() =>
                      start(async () => {
                        const r = await dismissAlertAction(tid, a.id!);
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
