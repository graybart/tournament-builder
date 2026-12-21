"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { SNAPSHOT_VERSION, type Snapshot } from "@/lib/snapshot";
import { View } from "@/lib/publicView";
import type { LiveBoard } from "@/components/useBoards";

interface Live {
  snap: Snapshot;
  view: View;
  /** Last time the server confirmed our data is current (null until mounted). */
  lastOk: Date | null;
  online: boolean;
  /** A newer revision exists but couldn't be downloaded yet. */
  behind: boolean;
  mounted: boolean;
  /** A court scoreboard reported recently (pages showing boards poll them only then). */
  boardsLive: boolean;
  /** Live court scoreboards (from the same poll), by court. */
  liveBoards: Map<number, LiveBoard>;
}

const Ctx = createContext<Live | null>(null);

export function useLive(): Live {
  const v = useContext(Ctx);
  if (!v) throw new Error("useLive outside LiveProvider");
  return v;
}

/** Poll delay: quick while things change, slower when the event is quiet, slow after it's over. */
export function nextDelay(unchanged: number, over: boolean): number {
  if (over) return 5 * 60_000;
  if (unchanged < 10) return 12_000;
  if (unchanged < 20) return 20_000;
  return 30_000;
}

/**
 * Holds the current snapshot and keeps it fresh:
 * - polls a tiny CDN-cached revision endpoint (only while the page is visible),
 * - downloads the full snapshot only when the revision changes,
 * - re-estimates match times every 30s so late-running courts show later times.
 */
export function LiveProvider({ initial, children }: { initial: Snapshot; children: React.ReactNode }) {
  const [snap, setSnap] = useState(initial);
  // First render uses the server's clock so SSR and hydration match.
  const [now, setNow] = useState(() => new Date(initial.generatedAt));
  const [lastOk, setLastOk] = useState<Date | null>(null);
  const [online, setOnline] = useState(true);
  const [behind, setBehind] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [boardsLive, setBoardsLive] = useState(false);
  const [liveBoards, setLiveBoards] = useState<Map<number, LiveBoard>>(() => new Map());
  const revRef = useRef(initial.rev);

  useEffect(() => {
    setMounted(true);
    setNow(new Date());
    setLastOk(new Date());
    setOnline(navigator.onLine);
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const slug = initial.tournament.slug;
    const endDay = new Date(`${initial.tournament.endDate}T23:59:59Z`).getTime() + 24 * 3600_000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let unchanged = 0;
    let stopped = false;
    let inFlight = false;
    let again = false; // a poll was requested while one was running

    const schedule = (ms: number) => {
      clearTimeout(timer);
      if (!stopped && document.visibilityState === "visible") timer = setTimeout(poll, ms);
    };

    async function poll() {
      if (stopped) return;
      if (inFlight) {
        again = true;
        return;
      }
      inFlight = true;
      try {
        // Shared 3-second buckets so phones hit the same CDN cache entry.
        const bucket = Math.floor(Date.now() / 3000);
        const r = await fetch(`/api/t/${encodeURIComponent(slug)}/rev?b=${bucket}`);
        if (!r.ok) throw new Error(String(r.status));
        const { rev, boards, live } = (await r.json()) as { rev: number; boards?: boolean; live?: LiveBoard[] };
        setBoardsLive(!!boards);
        setLiveBoards(new Map((live ?? []).map((b) => [b.courtId, b])));
        if (rev !== revRef.current) {
          const s = await fetch(`/api/t/${encodeURIComponent(slug)}/snapshot?rev=${rev}&v=${SNAPSHOT_VERSION}`);
          if (!s.ok) throw new Error(String(s.status));
          const next = (await s.json()) as Snapshot;
          if (next.rev >= revRef.current) {
            revRef.current = next.rev;
            setSnap(next);
          }
          unchanged = 0;
        } else {
          unchanged++;
        }
        setBehind(false);
        setLastOk(new Date());
        setNow(new Date());
        // Live scores: every 3 s while a court scoreboard is reporting.
        schedule(boards ? 3000 : nextDelay(unchanged, Date.now() > endDay));
      } catch {
        setBehind(true);
        schedule(15_000);
      } finally {
        inFlight = false;
        if (again) {
          again = false;
          poll();
        }
      }
    }

    const onVisible = () => {
      if (document.visibilityState === "visible") poll();
      else clearTimeout(timer);
    };
    const onOnline = () => {
      setOnline(true);
      poll();
    };
    const onOffline = () => setOnline(false);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    // First check soon after load (learns whether court scoreboards are live), then the normal cadence.
    schedule(1500);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [initial.tournament.slug, initial.tournament.endDate]);

  const view = useMemo(() => new View(snap, now), [snap, now]);
  const value = useMemo(() => ({ snap, view, lastOk, online, behind, mounted, boardsLive, liveBoards }), [snap, view, lastOk, online, behind, mounted, boardsLive, liveBoards]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
