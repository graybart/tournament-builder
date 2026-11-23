import { Flash, type FlashParams } from "@/components/Flash";
import { NewTournamentForm } from "./NewTournamentForm";

export default async function NewTournamentPage({ searchParams }: { searchParams: FlashParams }) {
  const sp = await searchParams;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-4 text-2xl font-bold tracking-tight">New tournament</h1>
      <Flash ok={sp.ok} error={sp.error} />
      <NewTournamentForm today={today} />
    </div>
  );
}
