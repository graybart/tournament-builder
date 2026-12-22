"use client";

import { useEffect, useSyncExternalStore } from "react";
import { BOARD_FRESH_MS, type BoardState } from "@/lib/board";

export interface LiveBoard {
  courtId: number;
  state: BoardState;
  receivedAt: string;
  matchId: number | null;
  sides: boolean[];
}

/**
 * Live court scoreboards, shared by every component on the page. Polls `/api/t/<slug>/boards`
 * every 2 s while something is subscribed (and enabled) and the page is visible. Public pages pass
 * `enabled` only when the revision endpoint says a board reported recently, so quiet events cost
 * nothing extra.
 */
type Store = { boards: Map<number, LiveBoard>; listeners: Set<() => void>; timer: ReturnType<typeof setTimeout> | null; users: number };
const stores = new Map<string, Store>();
const EMPTY = new Map<number, LiveBoard>();

function storeFor(slug: string): Store {
  let s = stores.get(slug);
  if (!s) {
    s = { boards: EMPTY, listeners: new Set(), timer: null, users: 0 };
    stores.set(slug, s);
  }
  return s;
}

async function poll(slug: string) {
  const s = storeFor(slug);
  if (s.users === 0) return;
  if (document.visibilityState === "visible") {
    try {
      // 1-second bucket so viewers share the CDN cache entry.
      const r = await fetch(`/api/t/${slug}/boards?b=${Math.floor(Date.now() / 1000)}`, { cache: "no-store" });
      if (r.ok) {
        const j = (await r.json()) as { boards: LiveBoard[] };
        s.boards = new Map(j.boards.map((b) => [b.courtId, b]));
        s.listeners.forEach((l) => l());
      }
    } catch {}
  }
  s.timer = setTimeout(() => poll(slug), 2000);
}

export function useBoards(slug: string, enabled = true): Map<number, LiveBoard> {
  useEffect(() => {
    if (!enabled) return;
    const s = storeFor(slug);
    s.users++;
    if (s.users === 1) poll(slug);
    return () => {
      s.users--;
      if (s.users === 0 && s.timer) {
        clearTimeout(s.timer);
        s.timer = null;
      }
    };
  }, [slug, enabled]);
  return useSyncExternalStore(
    (l) => {
      const s = storeFor(slug);
      s.listeners.add(l);
      return () => s.listeners.delete(l);
    },
    () => storeFor(slug).boards,
    () => EMPTY,
  );
}

/** Board for a court if it reported recently. */
export function freshBoard(boards: Map<number, LiveBoard>, courtId: number | null | undefined): LiveBoard | null {
  if (!courtId) return null;
  const b = boards.get(courtId);
  if (!b) return null;
  return Date.now() - new Date(b.receivedAt).getTime() < BOARD_FRESH_MS ? b : null;
}
