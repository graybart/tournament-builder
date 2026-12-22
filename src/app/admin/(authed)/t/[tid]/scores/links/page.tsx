import { headers } from "next/headers";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db, type Tx } from "@/db/client";
import { getScheduleView } from "@/db/queries";
import { ensureReportTokens } from "@/db/reports";
import { sideLabels } from "@/db/format";
import { requireAdmin } from "@/lib/session";
import { regenerateLinks } from "../../reporting/actions";
import { Flash, type FlashParams } from "@/components/Flash";
import { SubNav } from "@/components/admin/SubNav";
import { CopyButton, CsvButton } from "@/components/admin/LinkTools";
import { SubmitButton } from "@/components/SubmitButton";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = { title: "Match links" };
export const dynamic = "force-dynamic";

/** Every match's secret score link, for QR codes on score sheets. */
export default async function MatchLinksPage({ params, searchParams }: { params: Promise<{ tid: string }>; searchParams: FlashParams }) {
  const [{ tid }, sp] = await Promise.all([params, searchParams]);
  const id = Number(tid);
  await requireAdmin(id);
  let view = await getScheduleView(id);
  if (!view) notFound();
  const t = view.tournament;
  const nav = (
    <SubNav
      items={[
        { href: `/admin/t/${t.id}/scores`, label: "Matches" },
        { href: `/admin/t/${t.id}/audit`, label: "Log" },
        { href: `/admin/t/${t.id}/scores/links`, label: "Match links" },
      ]}
    />
  );
  if (!t.settings.reporting?.links) {
    return (
      <div className="mx-auto max-w-xl">
        {nav}
        <Card className="p-6 text-center text-sm text-muted-foreground">Per-match links are off. Turn them on in Settings → Score reporting.</Card>
      </div>
    );
  }
  // Matches made since links were turned on (a rebuilt schedule, new bracket lines) get theirs now.
  if (view.matches.some((m) => !m.reportToken)) {
    await db.transaction((tx) => ensureReportTokens(tx as unknown as Tx, id));
    view = (await getScheduleView(id))!;
  }
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const names = new Map(view.teams.map((x) => [x.id, x.name]));
  const labels = await db.transaction((tx) => sideLabels(tx as unknown as Tx, id));
  const courtName = new Map(view.courts.map((c) => [c.id, c.name]));
  const rows = view.matches
    .slice()
    .sort((a, b) => a.number - b.number)
    .map((m) => ({
      id: m.id,
      number: m.number,
      teams: `${m.teamAId ? names.get(m.teamAId) : (labels.get(m.id)?.a ?? "TBD")} vs ${m.teamBId ? names.get(m.teamBId) : (labels.get(m.id)?.b ?? "TBD")}`,
      court: m.courtId ? (courtName.get(m.courtId) ?? "") : "",
      url: `${origin}/r/${m.reportToken}`,
    }));
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      {nav}
      <Flash ok={sp.ok} error={sp.error} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-lg text-sm text-muted-foreground">
          Each link lets whoever has it report that one match (they type their name). Print them as QR codes on the score sheets. Keep them private: anyone with a link can
          report that match.
        </p>
        <span className="flex gap-2">
          <CsvButton filename={`${t.slug}-match-links.csv`} rows={[["Match", "Teams", "Court", "Link"], ...rows.map((r) => [`M${r.number}`, r.teams, r.court, r.url])]} />
          <form action={regenerateLinks}>
            <input type="hidden" name="tid" value={id} />
            <SubmitButton variant="outline" size="sm" confirm="Make new links for every match? The old links and any printed QR codes stop working." confirmLabel="Make new links">
              New links
            </SubmitButton>
          </form>
        </span>
      </div>
      <Card className="gap-0 p-0">
        <ul className="divide-y">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
              <span className="w-12 font-bold">M{r.number}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{r.teams}</span>
                <span className="block truncate font-mono text-xs text-muted-foreground">{r.url}</span>
              </span>
              <CopyButton text={r.url} />
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
