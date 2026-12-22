import { cn } from "@/lib/utils";

/** The GT TournamentBuilder mark: "GT" in navy on a gold tile. */
export function AppMark({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("flex size-8 shrink-0 items-center justify-center rounded-md bg-gold text-sm font-black tracking-tight text-[#051e39]", className)}>
      GT
    </span>
  );
}
