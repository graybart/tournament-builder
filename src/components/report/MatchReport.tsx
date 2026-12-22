import { CheckCircle2 } from "lucide-react";
import { formatSets } from "@/engine/score";
import type { matchForReport } from "@/db/reportMatch";
import { Card } from "@/components/ui/card";
import { ScoreEntryForm } from "./ScoreEntryForm";

type M = NonNullable<Awaited<ReturnType<typeof matchForReport>>>;

/** Heading plus the score form, or why it can't be reported. */
export function MatchReport({ m, target, approval, reporterName }: { m: M; target: React.ComponentProps<typeof ScoreEntryForm>["target"]; approval: boolean; reporterName?: string }) {
  return (
    <>
      <div>
        <h1 className="text-2xl font-black">M{m.number}</h1>
        <p className="text-sm text-muted-foreground">{m.where}</p>
        <p className="mt-1 font-semibold">
          {m.teamA} <span className="font-normal text-muted-foreground">vs</span> {m.teamB}
        </p>
      </div>
      {m.status === "final" ? (
        <Card className="items-center gap-2 p-6 text-center">
          <CheckCircle2 className="size-8 text-success" />
          <p className="font-bold">This match is already final.</p>
          <p className="tabular-nums">{formatSets(m.sets)}</p>
          <p className="text-sm text-muted-foreground">If the score is wrong, tell the scorer’s table.</p>
        </Card>
      ) : !m.ready ? (
        <Card className="p-6 text-center text-sm text-muted-foreground">Both teams for this match aren’t decided yet.</Card>
      ) : (
        <ScoreEntryForm target={target} number={m.number} teamA={m.teamA} teamB={m.teamB} format={m.format} approval={approval} reporterName={reporterName} alreadyReported={m.pending} />
      )}
    </>
  );
}
