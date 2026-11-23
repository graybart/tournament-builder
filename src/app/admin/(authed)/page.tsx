import Link from "next/link";
import { CalendarDays, ChevronRight, MapPin, Plus } from "lucide-react";
import { listTournaments } from "@/db/queries";
import { setActiveTournament } from "../actions";
import { Flash, type FlashParams } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export default async function AdminHome({ searchParams }: { searchParams: FlashParams }) {
  const [list, sp] = await Promise.all([listTournaments(), searchParams]);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Tournaments</h1>
        <Button asChild>
          <Link href="/admin/new">
            <Plus /> New tournament
          </Link>
        </Button>
      </div>
      <Flash ok={sp.ok} error={sp.error} />
      {list.length === 0 ? (
        <Card className="items-center p-8 text-center text-muted-foreground">No tournaments yet. Create one to get started.</Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((t) => (
            <li key={t.id}>
              <Card className="flex-row flex-wrap items-center gap-3 px-4">
                <Link href={`/admin/t/${t.id}`} className="group min-w-0 flex-1">
                  <span className="flex items-center gap-1 text-lg font-bold group-hover:underline">
                    {t.name} <ChevronRight className="size-4 text-muted-foreground" />
                  </span>
                  <span className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <CalendarDays className="size-3.5" />
                      {t.startDate}
                      {t.endDate !== t.startDate ? ` – ${t.endDate}` : ""}
                    </span>
                    {t.venue && (
                      <span className="flex items-center gap-1">
                        <MapPin className="size-3.5" />
                        {t.venue}
                      </span>
                    )}
                  </span>
                </Link>
                {t.isActive ? (
                  <Badge variant="success">Active on public site</Badge>
                ) : (
                  <form action={setActiveTournament}>
                    <input type="hidden" name="id" value={t.id} />
                    <SubmitButton variant="outline" size="sm" pendingText="Activating…">
                      Make active
                    </SubmitButton>
                  </form>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
