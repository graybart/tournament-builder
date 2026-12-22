"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { ArrowLeftRight, ChevronDown, CircleAlert, Plug, Radio, Send, TerminalSquare, Unplug, Usb } from "lucide-react";
import { cn } from "@/lib/utils";
import { parseLine, signalLevel, type HeartbeatMsg, type HubStatusMsg, type InfoMsg, type PostedMsg, type ScoreMsg } from "@/lib/hub/protocol";
import { createHubConnection, serialSupported, type HubConnection, type HubConnState } from "@/lib/hub/serial";
import { homeIsA, toTeamSets, type Derived } from "@/engine/setInference";
import type { MatchFormat, SetScore } from "@/engine/types";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { confirmResultAction, setCourtMatchAction, setSetSideAction } from "./actions";

// ---------- server view (GET /api/admin/t/<tid>/hub) ----------

interface ServerMatch {
  id: number;
  number: number;
  label: string | null;
  status: "scheduled" | "live" | "final";
  teamAId: number | null;
  teamBId: number | null;
  version: number;
  sets: SetScore[];
  format: MatchFormat;
  /** Per set: HOME was team A. */
  sides: boolean[];
}
interface ServerCourt {
  court: { id: number; name: string; hubCourt: number | null };
  board: {
    matchId: number | null;
    pinned: boolean;
    heardAt: string;
    raw: { home: number; away: number; set: number; hs: number; as: number } | null;
    rssi: number | null;
    hops: number | null;
    derived: Derived | null;
  } | null;
  matches: ServerMatch[];
  waiting: { matchId: number; derived: Derived }[];
}
interface ServerView {
  courts: ServerCourt[];
  alerts: { id: number | null; kind: string; courtId: number | null; matchId: number | null; message: string; createdAt: string }[];
  teams: Record<string, string>;
}

/** What the page heard from each hub court itself (straight from the USB stream). */
interface Heard {
  home: number;
  away: number;
  set: number;
  hs: number;
  as: number;
  rssi: number;
  hops: number;
  at: number;
}

const HB_POST_MS = 5000;
const LOG_MAX = 400;

/**
 * `runner`: a scorer keeping the hub connected (e.g. an unattended computer). They see everything
 * but can't change which match a court scores, swap sides, confirm results, or send device commands.
 */
export function HubConsole({ tid, runner = false }: { tid: number; runner?: boolean }) {
  const [conn, setConn] = useState<HubConnState>("idle");
  const [connDetail, setConnDetail] = useState<string | null>(null);
  const [supported, setSupported] = useState(true);
  const [heard, setHeard] = useState<Map<number, Heard>>(() => new Map());
  const [hubInfo, setHubInfo] = useState<InfoMsg | null>(null);
  const [hubStatus, setHubStatus] = useState<(HubStatusMsg & { at: number }) | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [showJson, setShowJson] = useState(false);
  const [server, setServer] = useState<ServerView | null>(null);
  const [posting, setPosting] = useState<{ ok: boolean; at: number | null; error: string | null; queued: number }>({ ok: true, at: null, error: null, queued: 0 });
  const [, setTick] = useState(0);

  const connRef = useRef<HubConnection | null>(null);
  const outbox = useRef<PostedMsg[]>([]);
  const lastHbPost = useRef(new Map<number, number>());
  const showJsonRef = useRef(false);
  showJsonRef.current = showJson;

  const addLog = useCallback((text: string) => {
    const t = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
    setLog((l) => [...l.slice(-(LOG_MAX - 1)), `${t}  ${text}`]);
  }, []);

  // One line from the hub (real or simulated).
  const onLine = useCallback(
    (line: string) => {
      const p = parseLine(line);
      if (p.kind === "empty") return;
      if (p.kind === "log") return addLog(`# ${p.text}`);
      if (p.kind === "bad") return addLog(`⚠ ${p.why}: ${p.text.slice(0, 200)}`);
      const m = p.msg;
      if (showJsonRef.current) addLog(line.trim());
      if (m.t === "score" || m.t === "hb") {
        const h = m as ScoreMsg | HeartbeatMsg;
        setHeard((prev) => new Map(prev).set(h.court, { home: h.home, away: h.away, set: h.set, hs: h.hs, as: h.as, rssi: h.rssi, hops: h.hops, at: Date.now() }));
        if (m.t === "score") outbox.current.push(m);
        else if (Date.now() - (lastHbPost.current.get(m.court) ?? 0) >= HB_POST_MS) {
          lastHbPost.current.set(m.court, Date.now());
          outbox.current.push(m);
        }
      } else if (m.t === "reboot") {
        addLog(`court ${m.court} rebooted (seq starts over)`);
        outbox.current.push({ ...m, rid: `${Date.now()}-${m.court}-${Math.random().toString(36).slice(2, 8)}` });
      } else if (m.t === "info") {
        setHubInfo(m);
        addLog(`hub info: ${m.role} fw ${m.fw}, mac ${m.mac}, channel ${m.chan}`);
      } else if (m.t === "hub") setHubStatus({ ...m, at: Date.now() });
      else if (m.t === "stat") addLog(`stats court ${m.court}: ${m.scores} scores, ${m.hbs} heartbeats, ${m.gaps} gaps, ${m.rssi} dBm, ${m.hops ? "relayed" : "direct"}, last ${Math.round(m.age / 1000)}s ago`);
    },
    [addLog],
  );

  // Serial connection (auto-reconnects to a port allowed before).
  useEffect(() => {
    setSupported(serialSupported());
    const c = createHubConnection({
      onLine,
      onState: (s, detail) => {
        setConn(s);
        setConnDetail(detail ?? null);
        if (s === "connected") {
          addLog("hub connected");
          void c.send("info");
        } else if (s === "unplugged") addLog("hub unplugged");
        else if (s === "error") addLog(`serial error: ${detail}`);
      },
    });
    connRef.current = c;
    setConn(c.state);
    return () => c.dispose();
  }, [onLine, addLog]);

  // Post court messages: scores right away (batched every 0.5 s), heartbeats throttled above.
  useEffect(() => {
    let inFlight = false;
    let backoffUntil = 0;
    const t = setInterval(async () => {
      if (inFlight || !outbox.current.length || Date.now() < backoffUntil) return;
      inFlight = true;
      const batch = outbox.current.slice(0, 300);
      try {
        const r = await fetch(`/api/admin/t/${tid}/hub`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: batch }) });
        if (!r.ok) {
          const j = (await r.json().catch(() => ({}))) as { error?: string };
          throw new Error(r.status === 401 ? "Signed out. Sign in again in another tab; scores are kept and will be sent." : (j.error ?? `Server error ${r.status}`));
        }
        outbox.current.splice(0, batch.length);
        setPosting({ ok: true, at: Date.now(), error: null, queued: outbox.current.length });
      } catch (e) {
        backoffUntil = Date.now() + 3000;
        // Don't let a long outage grow without bound: keep every score, but only the latest heartbeats.
        if (outbox.current.length > 3000) outbox.current = outbox.current.filter((m, i) => m.t !== "hb" || i > outbox.current.length - 100);
        setPosting((p) => ({ ok: false, at: p.at, error: e instanceof Error ? e.message : "Network error", queued: outbox.current.length }));
      } finally {
        inFlight = false;
      }
    }, 500);
    return () => clearInterval(t);
  }, [tid]);

  // What the server made of it: matches, derived sets, alerts.
  const refresh = useCallback(async () => {
    try {
      const r = await fetch(`/api/admin/t/${tid}/hub`, { cache: "no-store" });
      if (r.ok) setServer((await r.json()) as ServerView);
    } catch {}
  }, [tid]);
  useEffect(() => {
    void refresh();
    const t = setInterval(() => document.visibilityState === "visible" && void refresh(), 2000);
    const tick = setInterval(() => setTick((x) => x + 1), 1000);
    return () => {
      clearInterval(t);
      clearInterval(tick);
    };
  }, [refresh]);

  const send = (cmd: string) => {
    const c = cmd.trim();
    if (!c) return;
    void connRef.current?.send(c);
    addLog(`> ${c}`);
  };

  const mappedHub = new Set((server?.courts ?? []).map((c) => c.court.hubCourt).filter(Boolean));
  const unmapped = [...heard.keys()].filter((n) => !mappedHub.has(n)).sort((a, b) => a - b);
  const teamName = (id: number | null) => (id ? (server?.teams[id] ?? "?") : "TBD");

  return (
    <div className="flex flex-col gap-5">
      <ConnectionCard
        conn={conn}
        detail={connDetail}
        supported={supported}
        onConnect={() => void connRef.current?.connect()}
        onDisconnect={() => void connRef.current?.disconnect()}
        hubInfo={hubInfo}
        hubStatus={hubStatus}
        posting={posting}
      />

      {unmapped.length > 0 && (
        <Alert variant="warning">
          <CircleAlert />
          <AlertTitle>Hub courts not linked to a court: {unmapped.join(", ")}</AlertTitle>
          <AlertDescription>
            Their scores are ignored until a court has that Hub court # (
            <a href={`/admin/t/${tid}/advanced`} className="font-semibold text-link underline-offset-2 hover:underline">
              Advanced Features
            </a>
            ).
          </AlertDescription>
        </Alert>
      )}

      {server && server.courts.every((c) => !c.court.hubCourt) && (
        <Alert variant="warning">
          <CircleAlert />
          <AlertTitle>No court has a Hub court # yet</AlertTitle>
          <AlertDescription>
            {runner ? (
              "Ask an admin to set each court’s hub number (Advanced Features tab)."
            ) : (
              <>
                Set each court&rsquo;s number on the{" "}
                <a href={`/admin/t/${tid}/advanced`} className="font-semibold text-link underline-offset-2 hover:underline">
                  Advanced Features
                </a>{" "}
                tab first.
              </>
            )}
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {(server?.courts ?? [])
          .filter((c) => !!c.court.hubCourt)
          .map((c) => (
            <CourtCard key={c.court.id} tid={tid} runner={runner} c={c} heard={heard.get(c.court.hubCourt!) ?? null} teamName={teamName} alerts={server!.alerts.filter((a) => a.courtId === c.court.id)} onChanged={refresh} />
          ))}
      </div>

      {!runner && <DebugPanel connected={conn === "connected"} log={log} showJson={showJson} setShowJson={setShowJson} onSend={send} onClear={() => setLog([])} />}
    </div>
  );
}

/**
 * Commands and the raw log, kept out of the way so nobody changes a device by accident.
 * Device setup (roles, court numbers…) will live here once the firmware commands are settled.
 */
function DebugPanel({
  connected,
  log,
  showJson,
  setShowJson,
  onSend,
  onClear,
}: {
  connected: boolean;
  log: string[];
  showJson: boolean;
  setShowJson: (v: boolean) => void;
  onSend: (cmd: string) => void;
  onClear: () => void;
}) {
  const [cmd, setCmd] = useState("");
  return (
    <Collapsible className="rounded-xl border bg-card">
      <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between px-4 text-sm font-semibold">
        <span className="flex items-center gap-2">
          <TerminalSquare className="size-4" /> Debug
        </span>
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-4 border-t p-3">
        <section className="flex flex-col gap-2" aria-label="Hub commands">
          <h3 className="text-xs font-bold tracking-wider text-muted-foreground uppercase">Commands</h3>
          <div className="flex flex-wrap gap-2">
            {[
              ["info", "Hub details"],
              ["stats", "Per-court counts"],
              ["help", "List commands"],
            ].map(([c, what]) => (
              <Button key={c} type="button" variant="outline" size="sm" disabled={!connected} onClick={() => onSend(c!)} title={what}>
                <Send /> {c}
              </Button>
            ))}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              onSend(cmd);
              setCmd("");
            }}
          >
            <Input value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="Send a command to the hub…" aria-label="Command" className="font-mono" disabled={!connected} />
            <Button type="submit" variant="outline" disabled={!connected || !cmd.trim()}>
              Send
            </Button>
          </form>
          {!connected && <p className="text-xs text-muted-foreground">Connect the hub to send commands.</p>}
        </section>
        <section className="flex flex-col gap-2" aria-label="Log">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold tracking-wider text-muted-foreground uppercase">Log ({log.length})</h3>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={showJson} onChange={(e) => setShowJson(e.target.checked)} className="size-4" /> Show every JSON message
            </label>
          </div>
          <pre className="max-h-80 overflow-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed">{log.length ? log.slice().reverse().join("\n") : "Nothing yet."}</pre>
          <Button type="button" variant="ghost" size="sm" className="self-start" onClick={onClear}>
            Clear log
          </Button>
        </section>
      </CollapsibleContent>
    </Collapsible>
  );
}

const STATE_TEXT: Record<HubConnState, string> = {
  unsupported: "This browser can't talk to the hub",
  idle: "Not connected",
  connecting: "Connecting…",
  connected: "Hub connected",
  unplugged: "Hub unplugged",
  error: "Couldn't open the hub",
};

function ConnectionCard(p: {
  conn: HubConnState;
  detail: string | null;
  supported: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  hubInfo: InfoMsg | null;
  hubStatus: (HubStatusMsg & { at: number }) | null;
  posting: { ok: boolean; at: number | null; error: string | null; queued: number };
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Usb className="size-5" /> Scoreboard hub
        </CardTitle>
        <CardAction>
          <Badge variant={p.conn === "connected" ? "live" : p.conn === "unplugged" || p.conn === "error" ? "destructive" : "secondary"}>{STATE_TEXT[p.conn].toUpperCase()}</Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!p.supported && (
          <Alert variant="warning">
            <CircleAlert />
            <AlertTitle>Use Chrome or Edge on a computer</AlertTitle>
            <AlertDescription>Reading the USB hub needs Web Serial, which only desktop Chrome and Edge have. Open this page there on the scorer&rsquo;s-desk laptop.</AlertDescription>
          </Alert>
        )}
        {p.conn === "unplugged" && (
          <Alert variant="destructive">
            <Unplug />
            <AlertTitle>Hub unplugged</AlertTitle>
            <AlertDescription>Plug it back in: this page reconnects by itself. Courts keep their last score until they&rsquo;re heard from again.</AlertDescription>
          </Alert>
        )}
        {p.conn === "error" && p.detail && <p className="text-sm text-destructive">{p.detail}</p>}
        <div className="flex flex-wrap items-center gap-2">
          {p.supported && (p.conn === "connected" || p.conn === "connecting" ? (
            <Button type="button" variant="outline" onClick={p.onDisconnect}>
              <Unplug /> Disconnect
            </Button>
          ) : (
            <Button type="button" onClick={p.onConnect}>
              <Plug /> Connect hub
            </Button>
          ))}
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
          <Stat label="Firmware">{p.hubInfo ? `${p.hubInfo.fw} · ch ${p.hubInfo.chan}` : "—"}</Stat>
          <Stat label="Hub uptime">{p.hubStatus ? fmtUp(p.hubStatus.up) : "—"}</Stat>
          <Stat label="Messages received">{p.hubStatus ? p.hubStatus.rx.toLocaleString() : "—"}</Stat>
          <Stat label="Sending to server">
            <span className={cn(!p.posting.ok && "font-semibold text-destructive")}>
              {p.posting.ok ? (p.posting.at ? `OK · ${ago(p.posting.at)}` : "Waiting for scores") : `Failing (${p.posting.queued} queued)`}
            </span>
          </Stat>
        </dl>
        {!p.posting.ok && p.posting.error && <p className="text-sm text-destructive">{p.posting.error}</p>}
        <p className="text-xs text-muted-foreground">
          Keep this page open on the scorer&rsquo;s-desk laptop with the hub plugged in. Closing it stops live scores; reopening it picks up where it left off.
        </p>
      </CardContent>
    </Card>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums">{children}</dd>
    </div>
  );
}

const ago = (ms: number) => {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  return s < 2 ? "just now" : s < 120 ? `${s}s ago` : `${Math.round(s / 60)} min ago`;
};
const fmtUp = (ms: number) => {
  const m = Math.floor(ms / 60000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};
const SIGNAL_CLASS = { good: "bg-success", fair: "bg-warning", poor: "bg-destructive", unknown: "bg-muted-foreground" } as const;
const SIGNAL_TEXT = { good: "strong", fair: "fair", poor: "weak", unknown: "unknown" } as const;

function matchName(m: ServerMatch, teamName: (id: number | null) => string) {
  return `M${m.number}${m.label ? ` (${m.label})` : ""} · ${teamName(m.teamAId)} vs ${teamName(m.teamBId)}${m.status === "live" ? " · live" : ""}`;
}

function CourtCard({
  tid,
  runner,
  c,
  heard,
  teamName,
  alerts,
  onChanged,
}: {
  tid: number;
  runner: boolean;
  c: ServerCourt;
  heard: Heard | null;
  teamName: (id: number | null) => string;
  alerts: ServerView["alerts"];
  onChanged: () => void;
}) {
  const [pending, start] = useTransition();
  const [moveTo, setMoveTo] = useState<number | null | undefined>(undefined);
  const [confirming, setConfirming] = useState<{ match: ServerMatch; derived: Derived } | null>(null);
  const b = c.board;
  const attached = c.matches.find((m) => m.id === b?.matchId) ?? null;
  // Signal and "last heard": what this page heard itself, else what the server last stored.
  const lastAt = heard?.at ?? (b ? new Date(b.heardAt).getTime() : null);
  const rssi = heard?.rssi ?? b?.rssi ?? null;
  const hops = heard?.hops ?? b?.hops ?? null;
  const raw = heard ?? b?.raw ?? null;
  const level = signalLevel(rssi);
  const stale = !lastAt || Date.now() - lastAt > 15_000;
  const d = b?.derived ?? null;
  const run = (fn: () => Promise<{ ok: boolean; message: string }>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
      onChanged();
    });
  const hasPoints = !!d && (d.sets.length > 0 || d.current.home + d.current.away > 0);

  return (
    <Card id={`court-${c.court.id}`} className="scroll-mt-24">
      <CardHeader>
        <CardTitle className="text-lg">
          {c.court.name} <span className="text-sm font-normal text-muted-foreground">· hub court {c.court.hubCourt}</span>
        </CardTitle>
        <CardAction className="flex items-center gap-2">{stale ? <Badge variant="secondary">NOT LIVE</Badge> : <Badge variant="live">LIVE</Badge>}</CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span className="flex items-center gap-1.5">
            <span className={cn("size-2.5 rounded-full", SIGNAL_CLASS[level])} aria-hidden />
            Signal {SIGNAL_TEXT[level]}
            {rssi !== null && rssi > -127 && <span className="text-muted-foreground tabular-nums">({rssi} dBm)</span>}
          </span>
          <span>{hops === null ? "—" : hops === 0 ? "Direct" : `Relayed (${hops} hop${hops === 1 ? "" : "s"})`}</span>
          <span className={cn(stale && lastAt && "font-semibold text-warning-foreground")}>Last heard {lastAt ? ago(lastAt) : "never"}</span>
        </div>

        <div className="rounded-lg bg-muted/60 p-3 text-sm">
          <span className="text-xs font-bold tracking-wider text-muted-foreground uppercase">Console shows</span>
          {raw ? (
            <p className="tabular-nums">
              HOME <strong className="text-lg">{raw.home}</strong> – <strong className="text-lg">{raw.away}</strong> GUEST · set {raw.set} · sets won {raw.hs}–{raw.as}
            </p>
          ) : (
            <p className="text-muted-foreground">Nothing yet.</p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor={`match-${c.court.id}`} className="text-xs font-bold tracking-wider text-muted-foreground uppercase">
            Scoring match {b?.pinned ? "(set by hand)" : "(automatic)"}
          </Label>
          <NativeSelect
            id={`match-${c.court.id}`}
            value={b?.pinned && b.matchId ? String(b.matchId) : ""}
            disabled={pending || runner}
            onChange={(e) => setMoveTo(e.target.value === "" ? null : Number(e.target.value))}
          >
            <NativeSelectOption value="">Automatic{attached && !b?.pinned ? `: ${matchName(attached, teamName)}` : ""}</NativeSelectOption>
            {c.matches
              .filter((m) => m.status !== "final")
              .map((m) => (
                <NativeSelectOption key={m.id} value={m.id}>
                  {matchName(m, teamName)}
                </NativeSelectOption>
              ))}
          </NativeSelect>
          {!attached && <p className="text-sm text-muted-foreground">No match to score on this court (none left, or teams not known yet).</p>}
        </div>

        {attached && d && <SetsTable tid={tid} runner={runner} courtId={c.court.id} match={attached} derived={d} teamName={teamName} pending={pending} run={run} />}

        {alerts.filter((a) => a.kind !== "confirm" && a.kind !== "unconfirmed").length > 0 && (
          <ul className="flex flex-col gap-1.5">
            {alerts
              .filter((a) => a.kind !== "confirm" && a.kind !== "unconfirmed")
              .map((a, i) => (
                <li key={i} className="flex items-start gap-2 rounded-md bg-warning/15 px-2.5 py-1.5 text-sm">
                  <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning-foreground" />
                  {a.message}
                </li>
              ))}
          </ul>
        )}

        {c.waiting.map((w) => {
          const m = c.matches.find((x) => x.id === w.matchId)!;
          return (
            <div key={w.matchId} className="flex flex-wrap items-center gap-2 rounded-lg border border-live/40 bg-live/5 p-3 text-sm">
              <Radio className="size-4 text-live" />
              <span className="min-w-0 flex-1">
                <strong>M{m.number}</strong> is over on the scoreboard: {w.derived.sets.map((s) => `${s.home}–${s.away}`).join(", ")}
              </span>
              {runner ? (
                <span className="text-xs text-muted-foreground">An admin confirms it.</span>
              ) : (
                <Button type="button" size="sm" onClick={() => setConfirming({ match: m, derived: w.derived })}>
                  Confirm result
                </Button>
              )}
            </div>
          );
        })}
      </CardContent>

      <Dialog open={moveTo !== undefined} onOpenChange={(o) => !o && setMoveTo(undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{moveTo === null ? "Back to automatic?" : "Score a different match?"}</DialogTitle>
            <DialogDescription>
              {moveTo === null
                ? "The court will score the next unplayed match on its schedule."
                : attached && hasPoints
                  ? `The scoreboard has points recorded for M${attached.number}. If those points were really for the new match (it started early or late), move them too; M${attached.number} goes back to not started.`
                  : "New points from this court will go to the match you picked."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setMoveTo(undefined)}>
              Cancel
            </Button>
            {moveTo !== null && attached && hasPoints && (
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => {
                  const to = moveTo!;
                  setMoveTo(undefined);
                  run(() => setCourtMatchAction(tid, c.court.id, to, false));
                }}
              >
                Switch, leave points
              </Button>
            )}
            <Button
              type="button"
              disabled={pending}
              onClick={() => {
                const to = moveTo ?? null;
                setMoveTo(undefined);
                run(() => setCourtMatchAction(tid, c.court.id, to, to !== null && !!attached && hasPoints));
              }}
            >
              {moveTo !== null && attached && hasPoints ? "Switch and move points" : "Switch"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {confirming && (
        <ConfirmDialog
          tid={tid}
          match={confirming.match}
          derived={confirming.derived}
          teamName={teamName}
          onClose={() => setConfirming(null)}
          onSaved={onChanged}
        />
      )}
    </Card>
  );
}

/**
 * The match's sets as the scoreboard reported them, one row per set, with which team was HOME in
 * that set. HOME/GUEST follow the end of the court, so when teams change ends the director flips
 * that set; later sets follow it unless flipped again.
 */
function SetsTable({
  tid,
  runner,
  courtId,
  match,
  derived,
  teamName,
  pending,
  run,
}: {
  tid: number;
  runner: boolean;
  courtId: number;
  match: ServerMatch;
  derived: Derived;
  teamName: (id: number | null) => string;
  pending: boolean;
  run: (fn: () => Promise<{ ok: boolean; message: string }>) => void;
}) {
  const rows = [...derived.sets.map((s, i) => ({ i, s, live: false })), ...(derived.over ? [] : [{ i: derived.sets.length, s: derived.current, live: true }])];
  const a = teamName(match.teamAId);
  const b = teamName(match.teamBId);
  return (
    <div className="flex flex-col gap-2 text-sm">
      <span className="text-xs font-bold tracking-wider text-muted-foreground uppercase">Sets (worked out from the score history)</span>
      <ul className="flex flex-col divide-y rounded-lg border">
        {rows.map(({ i, s, live }) => {
          const aHome = homeIsA(match.sides, i);
          const ta = aHome ? s.home : s.away;
          const tb = aHome ? s.away : s.home;
          return (
            <li key={i} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2", live && "bg-live/5")}>
              <span className="w-14 font-semibold">
                Set {i + 1}
                {live && <span className="block text-[10px] font-bold text-live uppercase">now</span>}
              </span>
              <span className="min-w-0 flex-1 tabular-nums">
                {a} <strong>{ta}</strong> – <strong>{tb}</strong> {b}
              </span>
              <span className="text-xs text-muted-foreground">HOME: {aHome ? a : b}</span>
              {!runner && <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8"
                disabled={pending}
                aria-label={`Set ${i + 1}: make ${aHome ? b : a} HOME`}
                onClick={() => run(() => setSetSideAction(tid, courtId, match.id, i, !aHome))}
              >
                <ArrowLeftRight /> Switch
              </Button>}
            </li>
          );
        })}
      </ul>
      {derived.over && <p className="font-semibold text-live">Match over on the scoreboard.</p>}
      {rows.length === 1 && rows[0]!.s.home + rows[0]!.s.away === 0 && <p className="text-muted-foreground">No points yet.</p>}
      {!runner && (
        <p className="text-xs text-muted-foreground">HOME/GUEST follow the end of the court. When the teams change ends, press Switch on that set; later sets follow it.</p>
      )}
    </div>
  );
}

/** Pre-filled with the sets worked out from the scoreboard; editable before saving as final. */
function ConfirmDialog({
  tid,
  match,
  derived,
  teamName,
  onClose,
  onSaved,
}: {
  tid: number;
  match: ServerMatch;
  derived: Derived;
  teamName: (id: number | null) => string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [rows, setRows] = useState(() => toTeamSets(derived.sets, match.sides).map((s) => ({ a: String(s.a), b: String(s.b) })));
  const [pending, start] = useTransition();
  const a = teamName(match.teamAId);
  const bName = teamName(match.teamBId);
  const set = (i: number, k: "a" | "b", v: string) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v.replace(/\D/g, "").slice(0, 2) } : x)));
  const save = () =>
    start(async () => {
      const sets = rows.filter((r) => r.a !== "" || r.b !== "").map((r) => ({ a: Number(r.a || 0), b: Number(r.b || 0) }));
      const r = await confirmResultAction(tid, match.id, sets, match.version);
      if (r.ok) {
        toast.success(`M${match.number} confirmed.`);
        onClose();
        onSaved();
      } else toast.error(r.message);
    });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Confirm M{match.number}</DialogTitle>
          <DialogDescription>
            Worked out from the scoreboard, using each set&rsquo;s sides. Check it against the scoresheet, fix anything that&rsquo;s off (the ⇄ button swaps a set), then confirm.
            It counts in standings and brackets once confirmed.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-[3rem_1fr_1fr_auto] items-center gap-2 text-xs font-semibold text-muted-foreground">
            <span />
            <span className="truncate">{a}</span>
            <span className="truncate">{bName}</span>
            <span />
          </div>
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[3rem_1fr_1fr_auto] items-center gap-2">
              <span className="text-sm text-muted-foreground">Set {i + 1}</span>
              <Input aria-label={`Set ${i + 1} ${a}`} inputMode="numeric" value={r.a} onChange={(e) => set(i, "a", e.target.value)} className="tabular-nums" />
              <Input aria-label={`Set ${i + 1} ${bName}`} inputMode="numeric" value={r.b} onChange={(e) => set(i, "b", e.target.value)} className="tabular-nums" />
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Swap set ${i + 1} scores`} onClick={() => setRows((x) => x.map((y, j) => (j === i ? { a: y.b, b: y.a } : y)))}>
                <ArrowLeftRight />
              </Button>
            </div>
          ))}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setRows((x) => [...x, { a: "", b: "" }])}>
              Add set
            </Button>
            {rows.length > 1 && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setRows((x) => x.slice(0, -1))}>
                Remove last set
              </Button>
            )}
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" onClick={save} disabled={pending}>
            Confirm result
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
