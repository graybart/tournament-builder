"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Check, ChevronDown, Copy, KeyRound, Minus, Pause, Play, Plus, RotateCcw, Trash2 } from "lucide-react";
import { BOARD_FRESH_MS, boardSummary, type BoardState } from "@/lib/board";
import { cn } from "@/lib/utils";
import { useBoards } from "@/components/useBoards";
import { Section } from "@/components/admin/bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { clearBoardAction, setBoardKeyAction, simulateBoardAction } from "./actions";

interface CourtRow {
  id: number;
  name: string;
  key: string | null;
}

/** Scoreboard devices: setup (keys), live state, and a simulator for testing without hardware. */
export function BoardsPanel({ tid, slug, endpoint, courts }: { tid: number; slug: string; endpoint: string; courts: CourtRow[] }) {
  const boards = useBoards(slug, true);
  return (
    <div className="flex flex-col gap-5">
      <Section
        title="Court scoreboards"
        description="Each court’s scoreboard controller (e.g. an ESP32) sends the board’s numbers here. Viewers see them live, and the score-entry screen offers them as a suggestion. Boards aren’t tied to a match: they belong to whatever is on that court."
      >
        <Setup endpoint={endpoint} />
      </Section>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {courts.map((c) => (
          <CourtBoardCard key={c.id} tid={tid} court={c} endpoint={endpoint} live={boards.get(c.id) ?? null} />
        ))}
      </div>
    </div>
  );
}

function Setup({ endpoint }: { endpoint: string }) {
  return (
    <Collapsible className="rounded-lg border">
      <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between px-3 text-sm font-semibold">
        How a device sends scores
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-2 border-t p-3 text-sm">
        <p>
          On every change (and every ~30 s as a heartbeat), <code>POST</code> JSON to <code className="break-all">{endpoint}</code> with header{" "}
          <code>Authorization: Bearer &lt;court key&gt;</code>:
        </p>
        <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">{`{"left": 18, "right": 15, "set": 2, "sets": [{"left": 25, "right": 21}]}`}</pre>
        <p className="text-muted-foreground">
          Only <code>left</code> and <code>right</code> are required. Optional: <code>set</code>, finished <code>sets</code>, <code>leftName</code>/<code>rightName</code>,{" "}
          <code>serving</code> (&quot;left&quot;/&quot;right&quot;). A sample ESP32 client is in <code>firmware/scoreboard-client</code> in the repo.
        </p>
      </CollapsibleContent>
    </Collapsible>
  );
}

function CourtBoardCard({ tid, court, endpoint, live }: { tid: number; court: CourtRow; endpoint: string; live: { state: BoardState; receivedAt: string } | null }) {
  const [pending, start] = useTransition();
  const fresh = live && Date.now() - new Date(live.receivedAt).getTime() < BOARD_FRESH_MS;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{court.name}</CardTitle>
        <CardDescription>{live ? `${boardSummary(live.state)} · ${fresh ? "live" : "last seen " + new Date(live.receivedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "No data yet"}</CardDescription>
        <CardAction>{fresh ? <Badge variant="live">LIVE</Badge> : <Badge variant="secondary">IDLE</Badge>}</CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <span className="text-xs font-bold tracking-wider text-muted-foreground uppercase">Device key</span>
          {court.key ? (
            <KeyRow k={court.key} endpoint={endpoint} />
          ) : (
            <p className="text-sm text-muted-foreground">No device set up for this court.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={pending} onClick={() => start(() => setBoardKeyAction(tid, court.id, "new"))}>
              <KeyRound /> {court.key ? "Replace key" : "Create key"}
            </Button>
            {court.key && (
              <Button variant="outline-destructive" size="sm" disabled={pending} onClick={() => start(() => setBoardKeyAction(tid, court.id, "remove"))}>
                Remove key
              </Button>
            )}
          </div>
        </div>
        <Simulator tid={tid} courtId={court.id} initial={live?.state ?? null} />
      </CardContent>
    </Card>
  );
}

function KeyRow({ k, endpoint }: { k: string; endpoint: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (what: string, text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(what);
      setTimeout(() => setCopied(null), 1500);
    });
  };
  const curl = `curl -X POST ${endpoint} -H "Authorization: Bearer ${k}" -H "Content-Type: application/json" -d '{"left":12,"right":10,"set":1}'`;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-2 py-1.5 text-sm">{k}</code>
        <Button variant="ghost" size="icon-sm" aria-label="Copy key" onClick={() => copy("key", k)}>
          {copied === "key" ? <Check /> : <Copy />}
        </Button>
      </div>
      <Button variant="link" size="sm" className="h-auto self-start px-0" onClick={() => copy("curl", curl)}>
        {copied === "curl" ? "Copied test command" : "Copy a test command (curl)"}
      </Button>
    </div>
  );
}

/** Pretend to be the court's scoreboard. */
function Simulator({ tid, courtId, initial }: { tid: number; courtId: number; initial: BoardState | null }) {
  const [st, setSt] = useState<BoardState>(initial ?? { left: 0, right: 0, set: 1, sets: [] });
  const [auto, setAuto] = useState(false);
  const ref = useRef(st);
  ref.current = st;

  const send = (next: BoardState) => {
    setSt(next);
    simulateBoardAction(tid, courtId, next).then((r) => !r.ok && toast.error(r.message ?? "Couldn’t update the board."));
  };
  const point = (side: "left" | "right", d: 1 | -1) => send({ ...ref.current, [side]: Math.max(0, Math.min(99, ref.current[side] + d)) });
  const endSet = () => {
    const s = ref.current;
    send({ left: 0, right: 0, set: (s.set ?? 1) + 1, sets: [...(s.sets ?? []), { left: s.left, right: s.right }] });
  };
  const reset = (start = 0) => send({ left: start, right: start, set: 1, sets: [] });

  // Auto-play: a rally every 2 s; ends sets at 25 (win by 2).
  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => {
      const s = ref.current;
      const hi = Math.max(s.left, s.right);
      if (hi >= 25 && Math.abs(s.left - s.right) >= 2) return endSet();
      point(Math.random() < 0.5 ? "left" : "right", 1);
    }, 2000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);

  const side = (s: "left" | "right") => (
    <div className="flex flex-1 flex-col items-center gap-1.5">
      <span className="text-xs font-semibold text-muted-foreground uppercase">{s}</span>
      <span className="text-4xl font-black tabular-nums">{st[s]}</span>
      <div className="flex gap-1">
        <Button variant="outline" size="icon-sm" aria-label={`${s} minus one`} onClick={() => point(s, -1)}>
          <Minus />
        </Button>
        <Button size="icon-sm" aria-label={`${s} plus one`} onClick={() => point(s, 1)}>
          <Plus />
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-dashed p-3">
      <span className="text-xs font-bold tracking-wider text-muted-foreground uppercase">Simulator (pretends to be the device)</span>
      <div className="flex items-center gap-2">
        {side("left")}
        <span className="text-xl text-muted-foreground">–</span>
        {side("right")}
      </div>
      <p className={cn("text-center text-xs text-muted-foreground tabular-nums")}>
        Set {st.set ?? 1}
        {st.sets && st.sets.length > 0 && <> · earlier: {st.sets.map((x) => `${x.left}–${x.right}`).join(", ")}</>}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="outline" size="sm" onClick={endSet}>
          End set
        </Button>
        <Button variant="outline" size="sm" onClick={() => reset(0)}>
          <RotateCcw /> New match
        </Button>
        <Button variant="outline" size="sm" onClick={() => reset(4)}>
          Start at 4–4
        </Button>
        <Button variant={auto ? "default" : "outline"} size="sm" onClick={() => setAuto((a) => !a)}>
          {auto ? <Pause /> : <Play />} {auto ? "Stop auto-play" : "Auto-play"}
        </Button>
        <Button variant="ghost" size="sm" className="text-destructive" onClick={() => clearBoardAction(tid, courtId).then(() => toast.success("Board cleared."))}>
          <Trash2 /> Clear
        </Button>
      </div>
    </div>
  );
}
