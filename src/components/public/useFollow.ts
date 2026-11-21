"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Teams this device follows ("Favorites"), stored per tournament in localStorage and shared by
 * every component on the page (and other tabs) through one small store.
 */
const listeners = new Set<() => void>();
const cache = new Map<string, number[]>();
const EMPTY: number[] = [];

function read(key: string): number[] {
  if (cache.has(key)) return cache.get(key)!;
  let ids: number[] = [];
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(v)) ids = v.filter((x) => typeof x === "number");
  } catch {}
  cache.set(key, ids);
  return ids;
}

function write(key: string, ids: number[]) {
  cache.set(key, ids);
  try {
    localStorage.setItem(key, JSON.stringify(ids));
  } catch {}
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key) cache.delete(e.key);
    l();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
}

export function useFollow(slug: string) {
  const key = `tb:${slug}:follow`;
  const ids = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => EMPTY,
  );
  const toggle = useCallback(
    (id: number) => {
      const cur = read(key);
      write(key, cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
    },
    [key],
  );
  const setMany = useCallback(
    (list: number[], on: boolean) => {
      const cur = read(key);
      write(key, on ? [...new Set([...cur, ...list])] : cur.filter((x) => !list.includes(x)));
    },
    [key],
  );
  return { ids, toggle, setMany, has: (id: number) => ids.includes(id) };
}
