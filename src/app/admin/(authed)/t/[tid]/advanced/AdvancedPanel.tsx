"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Check, ChevronDown, Copy, ExternalLink, KeyRound, Minus, MonitorPlay, Pause, Play, Plus, RotateCcw, Trash2 } from "lucide-react";
import { BOARD_FRESH_MS, boardSummary, type BoardState } from "@/lib/board";
import { cn } from "@/lib/utils";
import { useBoards } from "@/components/useBoards";
import { Section } from "@/components/admin/bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { describeScoreLink, normalizeScoreLink } from "@/lib/scoreLink";
import { clearBoardAction, setBoardKeyAction, setCourtLinkAction, simulateBoardAction } from "./actions";

interface CourtRow {
  id: number;
  name: string;
  key: string | null;
  stream: string | null;
  score: string | null;
}

/**
 * Advanced Features, court by court: the stream link and/or the live scoreboard (a device such
 * as an ESP32, or another app's live page), depending on which features are on.
 */
export function AdvancedPanel({
  tid,
  slug,
  endpoint,
  courts,
  streams,
  scoreboards,
}: {
  tid: number;
  slug: string;
  endpoint: string;
  courts: CourtRow[];
  streams: boolean;
  scoreboards: boolean;
}) {
  const boards = useBoards(slug, scoreboards);
  return (
    <div className="flex flex-col gap-5">
      <Section
        title="Advanced Features"
        description={
          <>
            {[streams && "Stream links", scoreboards && "live scoreboards"].filter(Boolean).join(" and ")} for each court. Turn features on or off under{" "}
            <a href={`/admin/t/${tid}#advanced`} className="font-semibold text-link underline-offset-2 hover:underline">
              Settings → Advanced features
            </a>
            .
          </>
        }
      >
        {scoreboards && <Setup endpoint={endpoint} />}
      </Section>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {courts.map((c) => (
          <CourtCard key={c.id} tid={tid} court={c} endpoint={endpoint} live={boards.get(c.id) ?? null} streams={streams} scoreboards={scoreboards} />
        ))}
      </div>
    </div>
  );
}

function Setup({ endpoint }: { endpoint: string }) {
  return (
    <Collapsible className="rounded-lg border">
      <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between px-3 text-sm font-semibold">
        Where live scores can come from
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-3 border-t p-3 text-sm">
        <div className="flex flex-col gap-1">
          <strong>Another scoring app&rsquo;s live page</strong>
          <p>
            In the iPhone <em>Scoreboard</em> app, start a Live Display on the court&rsquo;s scoring phone and paste its display code (e.g. <code>JG34KGN3</code>) or link. Any other
            app with a live web page works the same way: paste its link. Viewers get a <strong>Live score</strong> button that opens that page.
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <strong>A scoreboard device on the court (e.g. an ESP32)</strong>
          <p>
            On every change (and every ~30 s as a heartbeat), <code>POST</code> JSON to <code className="break-all">{endpoint}</code> with header{" "}
            <code>Authorization: Bearer &lt;court key&gt;</code>:
          </p>
          <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">{`{"left": 18, "right": 15, "set": 2, "sets": [{"left": 25, "right": 21}]}`}</pre>
          <p className="text-muted-foreground">
            Only <code>left</code> and <code>right</code> are required. Optional: <code>set</code>, finished <code>sets</code>, <code>leftName</code>/<code>rightName</code>,{" "}
            <code>serving</code> (&quot;left&quot;/&quot;right&quot;). Viewers see the numbers live, and the score-entry screen offers them as a suggestion. A sample ESP32
            client is in <code>firmware/scoreboard-client</code> in the repo.
          </p>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Stream or live-score link for one court: type, save, clear. */
function LinkField({ tid, courtId, kind, initial }: { tid: number; courtId: number; kind: "stream" | "score"; initial: string | null }) {
  const [value, setValue] = useState(initial ?? "");
  const [saved, setSaved] = useState(initial ?? "");
  const [pending, start] = useTransition();
  const id = `${kind}-${courtId}`;
  const save = (v: string) =>
    start(async () => {
      const r = await setCourtLinkAction(tid, courtId, kind, v);
      if (r.ok) {
        toast.success(r.message);
        setSaved(v.trim());
      } else toast.error(r.message);
    });
  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        save(value);
      }}
    >
      <Label htmlFor={id} className="text-xs font-bold tracking-wider text-muted-foreground uppercase">
        {kind === "stream" ? "Stream link" : "Live score page"}
      </Label>
      <div className="flex gap-2">
        <Input
          id={id}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={kind === "stream" ? "https://youtube.com/…" : "Display code (e.g. JG34KGN3) or https://…"}
          inputMode="url"
          autoComplete="off"
        />
        <Button type="submit" variant="outline" disabled={pending || value.trim() === saved}>
          Save
        </Button>
      </div>
      {saved && (
        <div className="flex flex-wrap items-center gap-x-3 text-sm">
          <a href={kind === "score" ? (normalizeScoreLink(saved) ?? saved) : saved} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-link underline-offset-2 hover:underline">
            {kind === "score" ? describeScoreLink(normalizeScoreLink(saved) ?? saved) : "Open stream"} <ExternalLink className="size-3.5" />
          </a>
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto px-0 text-destructive"
            disabled={pending}
            onClick={() => {
              setValue("");
              save("");
            }}
          >
            Remove
          </Button>
        </div>
      )}
    </form>
  );
}

/** A small live view of the linked page. Each open preview counts as one of its viewers. */
function ScorePreview({ url }: { url: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => setOpen((o) => !o)}>
        <MonitorPlay /> {open ? "Hide preview" : "Preview here"}
      </Button>
      {open && (
        <>
          <iframe src={url} title="Live score preview" className="aspect-video w-full rounded-lg border bg-black" referrerPolicy="no-referrer" />
          <p className="text-xs text-muted-foreground">The Scoreboard app allows about 20 screens per display code, and this preview counts as one. Close it when you&rsquo;re done.</p>
        </>
      )}
    </div>
  );
}

function CourtCard({
  tid,
  court,
  endpoint,
  live,
  streams,
  scoreboards,
}: {
  tid: number;
  court: CourtRow;
  endpoint: string;
  live: { state: BoardState; receivedAt: string } | null;
  streams: boolean;
  scoreboards: boolean;
}) {
  const [pending, start] = useTransition();
  const fresh = live && Date.now() - new Date(live.receivedAt).getTime() < BOARD_FRESH_MS;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{court.name}</CardTitle>
        {scoreboards && (
          <CardDescription>
            Device: {live ? `${boardSummary(live.state)} · ${fresh ? "live" : "last seen " + new Date(live.receivedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "no data yet"}
          </CardDescription>
        )}
        {scoreboards && <CardAction>{fresh ? <Badge variant="live">LIVE</Badge> : <Badge variant="secondary">IDLE</Badge>}</CardAction>}
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {streams && <LinkField tid={tid} courtId={court.id} kind="stream" initial={court.stream} />}
        {scoreboards && (
          <>
            <div className="flex flex-col gap-2">
              <LinkField tid={tid} courtId={court.id} kind="score" initial={court.score} />
              {court.score && <ScorePreview url={court.score} />}
            </div>
            <Collapsible defaultOpen={!!court.key} className="rounded-lg border">
              <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between px-3 text-sm font-semibold">
                Scoreboard device (ESP32)
                <ChevronDown className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
              </CollapsibleTrigger>
              <CollapsibleContent className="flex flex-col gap-4 border-t p-3">
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-bold tracking-wider text-muted-foreground uppercase">Device key</span>
                  {court.key ? <KeyRow k={court.key} endpoint={endpoint} /> : <p className="text-sm text-muted-foreground">No device set up for this court.</p>}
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
              </CollapsibleContent>
            </Collapsible>
          </>
        )}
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
