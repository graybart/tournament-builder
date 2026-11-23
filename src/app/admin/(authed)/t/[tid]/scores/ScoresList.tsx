"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ScoreDialog } from "./ScoreDialog";
import { ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export interface ListMatch {
  id: number;
  number: number;
  courtId: number | null;
  court: string;
  label: string;
  time: string;
  teamA: string;
  teamB: string;
  status: "scheduled" | "live" | "final";
  score: string;
  needsReview: boolean;
}

const KEY = "tb-scores-court";

export function ScoresList({ tid, courts, matches }: { tid: number; courts: { id: number; name: string }[]; matches: ListMatch[] }) {
  const [court, setCourt] = useState<number | "all">("all");
  const [q, setQ] = useState("");
  const [showDone, setShowDone] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const asked = Number(params.get("match"));
  const [openId, setOpenId] = useState<number | null>(asked > 0 ? asked : null);
  const openMatch = (id: number | null) => {
    setOpenId(id);
    // Keep the open match in the URL so a reload (or a shared link) reopens it.
    router.replace(id ? `${pathname}?match=${id}` : pathname, { scroll: false });
  };

  // Remember the organizer's court on this device.
  useEffect(() => {
    try {
      const v = localStorage.getItem(KEY);
      if (v) setCourt(v === "all" ? "all" : Number(v));
    } catch {}
  }, []);
  const pickCourt = (c: number | "all") => {
    setCourt(c);
    try {
      localStorage.setItem(KEY, String(c));
    } catch {}
  };

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return matches.filter(
      (m) =>
        (court === "all" || m.courtId === court) &&
        (!needle ||
          m.teamA.toLowerCase().includes(needle) ||
          m.teamB.toLowerCase().includes(needle) ||
          `m${m.number}` === needle ||
          String(m.number) === needle),
    );
  }, [matches, court, q]);

  const open = filtered.filter((m) => m.status !== "final");
  const done = filtered.filter((m) => m.status === "final");

  const Row = ({ m }: { m: ListMatch }) => (
    <li>
      <button
        type="button"
        onClick={() => openMatch(m.id)}
        className={cn(
          "flex min-h-16 w-full flex-col gap-1 rounded-xl border-2 bg-card px-3 py-2.5 text-left shadow-xs transition-colors hover:bg-accent/50",
          m.status === "live" ? "border-live" : m.needsReview ? "border-warning" : "border-border",
        )}
      >
        <span className="flex items-baseline justify-between gap-2 text-sm">
          <span className="font-bold">M{m.number}</span>
          <span className="truncate text-muted-foreground">
            {m.court} · {m.label}
          </span>
          <span className="font-semibold">{m.time}</span>
        </span>
        <span className="leading-snug font-semibold">
          {m.teamA} <span className="font-normal text-muted-foreground">vs</span> {m.teamB}
        </span>
        <span className="flex items-center gap-2 text-sm">
          {m.status === "live" && <Badge variant="live">LIVE</Badge>}
          {m.status === "final" && <Badge variant="success">FINAL</Badge>}
          {m.needsReview && <Badge variant="warning">CHECK</Badge>}
          <span className="tabular-nums">{m.score}</span>
        </span>
      </button>
    </li>
  );

  return (
    <div className="flex flex-col gap-4">
      <ScoreDialog
        tid={tid}
        matchId={openId}
        onOpenMatch={(id) => openMatch(id)}
        onClose={(saved) => {
          openMatch(null);
          if (saved) router.refresh();
        }}
      />
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input id="search" type="search" aria-label="Find a match" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Team name or match number" className="rounded-full pl-10" />
      </div>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        aria-label="Court"
        value={String(court)}
        onValueChange={(v) => v && pickCourt(v === "all" ? "all" : Number(v))}
        className="flex-wrap gap-2 shadow-none"
      >
        {[{ id: "all" as const, name: "All courts" }, ...courts].map((c) => (
          <ToggleGroupItem key={c.id} value={String(c.id)} className="flex-none rounded-md! border! px-3">
            {c.name}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>

      <section aria-labelledby="open-h" className="flex flex-col gap-2">
        <h2 id="open-h" className="flex items-center gap-2 font-semibold">
          To play <Badge variant="secondary">{open.length}</Badge>
        </h2>
        {open.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing left here.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {open.map((m) => (
              <Row key={m.id} m={m} />
            ))}
          </ul>
        )}
      </section>

      <Collapsible open={showDone} onOpenChange={setShowDone} className="flex flex-col gap-2">
        <CollapsibleTrigger asChild>
          <Button variant="outline" id="done-h">
            {showDone ? "Hide" : "Show"} completed ({done.length})
            <ChevronDown className={cn("transition-transform", showDone && "rotate-180")} />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ul className="flex flex-col gap-2">
            {done.map((m) => (
              <Row key={m.id} m={m} />
            ))}
          </ul>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
