"use client";

import { useEffect, useState } from "react";
import { formatTime } from "@/lib/time";
import { useLive } from "./LiveProvider";

function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`;
}

/**
 * Always-visible freshness indicator. Neutral when data was confirmed recently; amber after the
 * organizer-set "stale after" minutes without a successful check; red when offline or much later.
 */
export function StaleBanner() {
  const { snap, lastOk, online, behind, mounted } = useLive();
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 5000);
    return () => clearInterval(t);
  }, []);

  const tz = snap.tournament.timezone;
  const changed = formatTime(new Date(snap.updatedAt), tz);
  const staleMs = snap.tournament.staleAfterMinutes * 60_000;
  const since = mounted && lastOk ? Date.now() - lastOk.getTime() : 0;
  const level = !online || since > staleMs * 3 ? "red" : since > staleMs || behind ? "amber" : "ok";

  const styles = {
    ok: "bg-navy text-white",
    amber: "bg-buzz text-navy",
    red: "bg-azalea text-white",
  }[level];

  let text: React.ReactNode;
  if (!mounted) text = <>Last change {changed}</>;
  else if (!online) text = <><strong>Offline.</strong> Showing scores as of {changed}; they may be out of date.</>;
  else if (level === "red") text = <><strong>Not updated for {ago(since)}.</strong> Scores may be out of date. Pull to refresh.</>;
  else if (level === "amber") text = <><strong>Having trouble updating</strong> (last checked {ago(since)}). Last change {changed}.</>;
  else
    text = (
      <>
        <span aria-hidden className="mr-1.5 inline-block size-2 animate-pulse rounded-full bg-lawn align-middle ring-2 ring-white/60" />
        Live · last change {changed} · checked {ago(since)}
      </>
    );

  return (
    <div className={"sticky top-0 z-30 px-4 py-1.5 text-center text-sm font-medium " + styles} role="status" aria-live={level === "ok" ? "off" : "polite"}>
      {text}
    </div>
  );
}
