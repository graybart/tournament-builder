"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Inbox, X } from "lucide-react";
import { toast } from "sonner";
import { decideReportAction } from "@/app/admin/(authed)/t/[tid]/reporting/actions";
import type { SetScore } from "@/engine/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export interface PendingView {
  id: number;
  number: number;
  teamA: string;
  teamB: string;
  sets: SetScore[];
  reporter: string;
  via: string;
  at: string;
  matchFinal: boolean;
  matchSets: SetScore[];
}

const VIA: Record<string, string> = { scorer: "scorer", password: "reporting password", link: "match link" };
const fmt = (sets: SetScore[]) => sets.map((s) => `${s.a}–${s.b}`).join(", ");

/** Scores tab: reported scores waiting for an admin to approve or reject them. */
export function PendingReports({ tid, reports }: { tid: number; reports: PendingView[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<number | null>(null);
  const [, start] = useTransition();
  if (!reports.length) return null;
  const decide = (r: PendingView, approve: boolean) => {
    setBusy(r.id);
    start(async () => {
      const res = await decideReportAction(tid, r.id, approve);
      (res.ok ? toast.success : toast.error)(res.message);
      setBusy(null);
      router.refresh();
    });
  };
  return (
    <Card id="reports" className="mb-4 gap-0 overflow-hidden border-live/40 p-0">
      <h2 className="flex items-center gap-2 border-b bg-live/5 px-4 py-2.5 font-bold">
        <Inbox className="size-4 text-live" /> {reports.length} reported score{reports.length === 1 ? "" : "s"} waiting for approval
      </h2>
      <ul className="divide-y">
        {reports.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">
                M{r.number}: {r.teamA} vs {r.teamB}
              </span>
              <span className="block text-lg font-bold tabular-nums">{fmt(r.sets)}</span>
              <span className="block text-xs text-muted-foreground">
                {r.reporter} via {VIA[r.via] ?? r.via} · {new Date(r.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
              </span>
              {r.matchFinal && <span className="block text-xs font-semibold text-warning-foreground">Already final as {fmt(r.matchSets)}. Approving replaces it.</span>}
            </span>
            <span className="flex gap-2">
              <Button size="sm" variant="outline" disabled={busy === r.id} onClick={() => decide(r, false)}>
                <X /> Reject
              </Button>
              <Button size="sm" disabled={busy === r.id} onClick={() => decide(r, true)}>
                <Check /> Approve
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
