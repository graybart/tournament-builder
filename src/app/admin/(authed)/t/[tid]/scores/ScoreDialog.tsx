"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { History, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ScoreForm } from "./[mid]/ScoreForm";
import { getScoreDialogAction, type ScoreDialogData } from "./actions";

/** Score entry in a pop-up over the match list. */
export function ScoreDialog({
  tid,
  matchId,
  onOpenMatch,
  onClose,
}: {
  tid: number;
  matchId: number | null;
  onOpenMatch: (id: number) => void;
  onClose: (saved: boolean) => void;
}) {
  const [data, setData] = useState<ScoreDialogData | null>(null);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (matchId === null) return;
    let live = true;
    setData(null);
    setFailed(false);
    getScoreDialogAction(tid, matchId)
      .then((d) => {
        if (!live) return;
        if (d) setData(d);
        else setFailed(true);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [tid, matchId]);

  return (
    <Dialog
      open={matchId !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose(saved);
          setSaved(false);
        }
      }}
    >
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{data ? `M${data.match.number} · ${data.match.court}` : "Match"}</DialogTitle>
          <DialogDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>{data ? `${data.match.label} · ${data.match.time}` : "Loading…"}</span>
            {data && (
              <Button asChild variant="link" size="sm" className="h-auto px-0">
                <Link href={`/admin/t/${tid}/audit?match=${data.match.id}`}>
                  <History /> Edit history
                </Link>
              </Button>
            )}
          </DialogDescription>
        </DialogHeader>
        {failed ? (
          <p className="text-sm text-destructive">Couldn’t load this match.</p>
        ) : !data ? (
          <div className="flex justify-center py-10">
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <ScoreForm
            key={data.match.id}
            tid={data.tid}
            slug={data.slug}
            courtId={data.courtId}
            liveScoreboards={data.liveScoreboards}
            format={data.format}
            match={data.match}
            onOpenMatch={onOpenMatch}
            onSaved={() => setSaved(true)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
