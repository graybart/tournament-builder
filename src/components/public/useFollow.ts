"use client";

import { useCallback, useEffect, useState } from "react";

/** Teams this device follows ("my teams"), stored per tournament in localStorage. */
export function useFollow(slug: string) {
  const key = `tb:${slug}:follow`;
  const [ids, setIds] = useState<number[]>([]);
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(key) ?? "[]");
      if (Array.isArray(v)) setIds(v.filter((x) => typeof x === "number"));
    } catch {}
  }, [key]);
  const toggle = useCallback(
    (id: number) => {
      setIds((prev) => {
        const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
        try {
          localStorage.setItem(key, JSON.stringify(next));
        } catch {}
        return next;
      });
    },
    [key],
  );
  return { ids, toggle, has: (id: number) => ids.includes(id) };
}
