import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import { ChevronRight, LogOut, Radio } from "lucide-react";
import { apiHubRunner } from "@/lib/apiAuth";
import { db, type Tx } from "@/db/client";
import { scoreReports, tournaments } from "@/db/schema";
import { getScheduleView } from "@/db/queries";
import { sideLabels } from "@/db/format";
import { reportingOpen } from "@/db/reports";
import { currentReporter } from "@/lib/reporter";
import { formatTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { reporterSignIn, reporterSignOut } from "../actions";
import { logout } from "@/app/admin/actions";
import { ReportShell } from "@/components/report/ReportShell";
import { MatchFilter } from "@/components/report/MatchFilter";
import { Flash, type FlashParams } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export const metadata: Metadata = { title: "Report scores", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function ReportPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: FlashParams }) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const [t] = await db.select().from(tournaments).where(eq(tournaments.slug, slug));
  if (!t) notFound();
  const r = t.settings.reporting ?? {};
  const who = await currentReporter(t);
  // Scorers who may keep the USB hub running get a link to it.
  const runner = await apiHubRunner(t.id);
  const hubLink =
    runner && runner.account.role === "scorer" ? (
      <Button asChild variant="outline" className="self-start">
        <Link href={`/report/${t.slug}/hub`}>
          <Radio /> Run the live scoring hub
        </Link>
      </Button>
    ) : null;

  if (!who) {
    return (
      <ReportShell title={t.name}>
        <Flash ok={sp.ok} error={sp.error} />
        {hubLink}
        {!r.scorers && !r.password && !hubLink ? (
          <Card className="items-center p-6 text-center text-sm text-muted-foreground">Only the organizers report scores for this event.</Card>
        ) : null}
        {r.password && (
          <Card>
            <CardHeader>
              <CardTitle>Report scores</CardTitle>
              <CardDescription>Enter your name and the reporting password from the scorer’s table.</CardDescription>
            </CardHeader>
            <CardContent>
              <form action={reporterSignIn}>
                <input type="hidden" name="slug" value={t.slug} />
                <FieldGroup>
                  <Field>
                    <FieldLabel htmlFor="name">Your name</FieldLabel>
                    <Input id="name" name="name" autoComplete="name" required minLength={2} maxLength={60} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="password">Reporting password</FieldLabel>
                    <Input id="password" name="password" type="password" autoComplete="off" required />
                  </Field>
                  <SubmitButton size="lg" pendingText="Checking…">
                    Continue
                  </SubmitButton>
                </FieldGroup>
              </form>
            </CardContent>
          </Card>
        )}
        <Button asChild variant={r.password ? "ghost" : "default"} size={r.password ? "sm" : "lg"} className={cn(r.password && "self-center text-muted-foreground")}>
          <Link href={`/admin/login?next=${encodeURIComponent(`/report/${t.slug}`)}`}>{r.scorers ? "Sign in with a scorer or admin account" : "Organizer sign in"}</Link>
        </Button>
      </ReportShell>
    );
  }

  const view = (await getScheduleView(t.id))!;
  const names = new Map(view.teams.map((x) => [x.id, x.name]));
  const labels = await db.transaction((tx) => sideLabels(tx as unknown as Tx, t.id));
  const courtName = new Map(view.courts.map((c) => [c.id, c.name]));
  const courtOrder = new Map(view.courts.map((c, i) => [c.id, i]));
  const open = view.matches.filter((m) => m.status !== "final" && m.teamAId && m.teamBId);
  const pending = open.length
    ? new Set(
        (
          await db
            .select({ m: scoreReports.matchId })
            .from(scoreReports)
            .where(and(eq(scoreReports.status, "pending"), inArray(scoreReports.matchId, open.map((m) => m.id))))
        ).map((x) => x.m),
      )
    : new Set<number>();
  const rows = open
    .sort(
      (a, b) =>
        (a.status === "live" ? 0 : 1) - (b.status === "live" ? 0 : 1) ||
        (a.estStart?.getTime() ?? Infinity) - (b.estStart?.getTime() ?? Infinity) ||
        (courtOrder.get(a.courtId ?? -1) ?? 99) - (courtOrder.get(b.courtId ?? -1) ?? 99),
    )
    .map((m) => ({
      id: m.id,
      number: m.number,
      court: m.courtId ? (courtName.get(m.courtId) ?? "") : "",
      teams: `${names.get(m.teamAId!) ?? labels.get(m.id)?.a ?? "?"} vs ${names.get(m.teamBId!) ?? labels.get(m.id)?.b ?? "?"}`,
      live: m.status === "live",
      time: formatTime(m.actualStart ?? m.estStart, t.timezone),
      pending: pending.has(m.id),
    }));
  const signOut =
    who.via === "password" ? (
      <form action={reporterSignOut}>
        <input type="hidden" name="slug" value={t.slug} />
        <Button type="submit" variant="ghost" size="sm" className="text-header-foreground hover:bg-white/10 hover:text-header-foreground">
          <LogOut /> Sign out
        </Button>
      </form>
    ) : (
      <form action={logout}>
        <Button type="submit" variant="ghost" size="sm" className="text-header-foreground hover:bg-white/10 hover:text-header-foreground">
          <LogOut /> Sign out
        </Button>
      </form>
    );

  return (
    <ReportShell
      title={t.name}
      right={signOut}
      sub={
        <p className="text-sm text-muted-foreground">
          Signed in as <strong className="text-foreground">{who.name}</strong>
          {who.via === "admin" ? " (admin)" : ""}.{" "}
          {who.via !== "admin" && r.approval ? "Scores you send wait for an admin to approve them." : "Scores you send count right away."}
          {who.via === "admin" && (
            <>
              {" "}
              <Link href={`/admin/t/${t.id}/scores`} className="font-semibold text-link">
                Open Scores tab
              </Link>
            </>
          )}
        </p>
      }
    >
      <Flash ok={sp.ok} error={sp.error} />
      {hubLink}
      {!reportingOpen(r) && who.via === "admin" && (
        <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">Only admins can report right now. Let others in under Settings → Score reporting.</p>
      )}
      {rows.length === 0 ? (
        <Card className="items-center p-6 text-center text-sm text-muted-foreground">No matches are waiting for a score.</Card>
      ) : (
        <MatchFilter count={rows.length}>
          <ul className="flex flex-col gap-2">
            {rows.map((m) => (
              <li key={m.id} data-filter={`m${m.number} ${m.number} ${m.court} ${m.teams}`.toLowerCase()}>
                <Link
                  href={`/report/${t.slug}/m/${m.id}`}
                  className={cn("flex min-h-16 items-center gap-3 rounded-xl border bg-card px-4 py-2 shadow-xs hover:bg-accent", m.live && "border-live/50")}
                >
                  <span className="w-12 shrink-0 font-black">M{m.number}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{m.teams}</span>
                    <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                      {m.court && <span>{m.court}</span>}
                      <span>{m.live ? "Playing now" : m.time}</span>
                      {m.live && <Badge variant="live">LIVE</Badge>}
                      {m.pending && <Badge variant="secondary">Reported, waiting</Badge>}
                    </span>
                  </span>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        </MatchFilter>
      )}
    </ReportShell>
  );
}
