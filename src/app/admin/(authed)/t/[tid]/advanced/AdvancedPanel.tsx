"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ExternalLink, MonitorPlay, Usb } from "lucide-react";
import { BOARD_FRESH_MS, boardSummary } from "@/lib/board";
import { useBoards } from "@/components/useBoards";
import { Section } from "@/components/admin/bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { describeScoreLink, normalizeScoreLink } from "@/lib/scoreLink";
import { setCourtLinkAction } from "./actions";
import { setHubCourtAction } from "./hub/actions";
import { useLeaveGuard } from "@/components/admin/DirtyForm";

interface CourtRow {
  id: number;
  name: string;
  hubCourt: number | null;
  stream: string | null;
  score: string | null;
}

/**
 * Advanced Features, court by court: the stream link and/or the live scoreboard (the USB hub's
 * court number, or another app's live page), depending on which features are on.
 */
export function AdvancedPanel({ tid, slug, courts, streams, scoreboards }: { tid: number; slug: string; courts: CourtRow[]; streams: boolean; scoreboards: boolean }) {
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
        {scoreboards && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm">
            <span className="min-w-0 flex-1">
              Live scores come from the scoreboard hub plugged into the scorer&rsquo;s-desk laptop. Give each court its <strong>Hub court #</strong> (the number its unit
              reports), then open the Hub page in Chrome or Edge on that laptop.
            </span>
            <Button asChild>
              <Link href={`/admin/t/${tid}/advanced/hub`}>
                <Usb /> Open Hub
              </Link>
            </Button>
          </div>
        )}
      </Section>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {courts.map((c) => (
          <CourtCard key={c.id} tid={tid} court={c} live={boards.get(c.id) ?? null} streams={streams} scoreboards={scoreboards} />
        ))}
      </div>
    </div>
  );
}

/** The court number this court's unit reports through the hub. */
/** The pill shown next to a field that hasn't been saved. */
function Unsaved() {
  return <span className="self-center rounded-full bg-warning px-2.5 py-0.5 text-xs font-bold whitespace-nowrap text-warning-foreground">Unsaved changes</span>;
}

function HubCourtField({ tid, courtId, initial }: { tid: number; courtId: number; initial: number | null }) {
  const [value, setValue] = useState(initial === null ? "" : String(initial));
  const [saved, setSaved] = useState(initial === null ? "" : String(initial));
  useLeaveGuard(value.trim() !== saved);
  const [pending, start] = useTransition();
  const id = `hub-${courtId}`;
  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const v = value.trim();
          const r = await setHubCourtAction(tid, courtId, v === "" ? null : Number(v));
          if (r.ok) {
            toast.success(r.message);
            setSaved(v);
          } else toast.error(r.message);
        });
      }}
    >
      <Label htmlFor={id} className="text-xs font-bold tracking-wider text-muted-foreground uppercase">
        Hub court #
      </Label>
      <div className="flex gap-2">
        <Input id={id} value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, "").slice(0, 2))} inputMode="numeric" placeholder="Not on the hub" className="w-40" />
        <Button type="submit" variant={value.trim() === saved ? "secondary" : "default"} disabled={pending || value.trim() === saved}>
          Save
        </Button>
        {value.trim() !== saved && <Unsaved />}
      </div>
      <p className="text-xs text-muted-foreground">The number this court&rsquo;s scoreboard unit sends. It starts as the court&rsquo;s own number; clear it if the court has no unit.</p>
    </form>
  );
}

/** Stream or live-score link for one court: type, save, clear. */
function LinkField({ tid, courtId, kind, initial }: { tid: number; courtId: number; kind: "stream" | "score"; initial: string | null }) {
  const [value, setValue] = useState(initial ?? "");
  const [saved, setSaved] = useState(initial ?? "");
  const [pending, start] = useTransition();
  const id = `${kind}-${courtId}`;
  useLeaveGuard(value.trim() !== saved);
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
        <Button type="submit" variant={value.trim() === saved ? "secondary" : "default"} disabled={pending || value.trim() === saved}>
          Save
        </Button>
      </div>
      {value.trim() !== saved && <Unsaved />}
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
  live,
  streams,
  scoreboards,
}: {
  tid: number;
  court: CourtRow;
  live: { state: import("@/lib/board").BoardState; receivedAt: string } | null;
  streams: boolean;
  scoreboards: boolean;
}) {
  const fresh = live && Date.now() - new Date(live.receivedAt).getTime() < BOARD_FRESH_MS;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{court.name}</CardTitle>
        {scoreboards && !!court.hubCourt && (
          <CardDescription>
            Hub court {court.hubCourt} · {live ? `${boardSummary(live.state)} · ${fresh ? "live" : "last heard " + new Date(live.receivedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "not heard yet"}
          </CardDescription>
        )}
        {scoreboards && !!court.hubCourt && <CardAction>{fresh ? <Badge variant="live">LIVE</Badge> : <Badge variant="secondary">IDLE</Badge>}</CardAction>}
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {streams && <LinkField tid={tid} courtId={court.id} kind="stream" initial={court.stream} />}
        {scoreboards && (
          <>
            <HubCourtField tid={tid} courtId={court.id} initial={court.hubCourt} />
            <div className="flex flex-col gap-2">
              <LinkField tid={tid} courtId={court.id} kind="score" initial={court.score} />
              {court.score && <ScorePreview url={court.score} />}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
