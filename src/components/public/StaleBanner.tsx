"use client";

import { useEffect, useState } from "react";
import { formatTime } from "@/lib/time";
import { TriangleAlert } from "lucide-react";
import { useLive } from "./LiveProvider";

function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`;
}

/**
 * How fresh the data is. "ok" when confirmed recently; "amber" after the organizer-set
 * "stale after" minutes without a successful check; "red" when offline or much later.
 */
function useFreshness() {
  const { snap, lastOk, online, behind, mounted } = useLive();
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 5000);
    return () => clearInterval(t);
  }, []);
  const changed = formatTime(new Date(snap.updatedAt), snap.tournament.timezone);
  const staleMs = snap.tournament.staleAfterMinutes * 60_000;
  const since = mounted && lastOk ? Date.now() - lastOk.getTime() : 0;
  const level: "ok" | "amber" | "red" = !online || since > staleMs * 3 ? "red" : since > staleMs || behind ? "amber" : "ok";
  return { level, since, changed, online, mounted };
}

/** Compact status for the header: a pulsing dot and when data last changed. */
export function LiveStatus() {
  const { level, since, changed, mounted } = useFreshness();
  if (level !== "ok") return null;
  return (
    <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-header-foreground/85" title={mounted ? `Checked ${ago(since)}` : undefined}>
      <span aria-hidden className="relative flex size-2">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#4ade80] opacity-60" />
        <span className="relative inline-flex size-2 rounded-full bg-[#4ade80]" />
      </span>
      <span>
        Live<span className="hidden sm:inline"> · updated {changed}</span>
      </span>
    </span>
  );
}

/** Full-width warning, shown only when data may be out of date. */
export function StaleBanner() {
  const { level, since, changed, online } = useFreshness();
  if (level === "ok") return <div role="status" aria-live="off" className="sr-only">Live, last change {changed}</div>;
  const styles = level === "amber" ? "bg-warning text-warning-foreground" : "bg-live text-live-foreground";
  let text: React.ReactNode;
  if (!online) text = <><strong>Offline.</strong> Showing scores as of {changed}; they may be out of date.</>;
  else if (level === "red") text = <><strong>Not updated for {ago(since)}.</strong> Scores may be out of date. Pull to refresh.</>;
  else text = <><strong>Having trouble updating</strong> (last checked {ago(since)}). Last change {changed}.</>;
  return (
    <div className={"flex items-center justify-center gap-2 px-4 py-1.5 text-center text-sm font-medium " + styles} role="status" aria-live="polite">
      <TriangleAlert className="size-4 shrink-0" aria-hidden />
      {text}
    </div>
  );
}
