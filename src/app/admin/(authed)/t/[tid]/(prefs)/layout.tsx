import { ExternalLink } from "lucide-react";
import { notFound } from "next/navigation";
import { getTournament } from "@/db/queries";
import { getDivisionContext } from "@/lib/division";
import { SubNav } from "@/components/admin/SubNav";
import { Button } from "@/components/ui/button";

/** Tournament Preferences: the format builder, pools and brackets, with a link to public standings. */
export default async function PrefsLayout({ children, params }: { children: React.ReactNode; params: Promise<{ tid: string }> }) {
  const tid = Number((await params).tid);
  const t = await getTournament(tid);
  if (!t) notFound();
  const dctx = await getDivisionContext(t.id);
  const base = `/admin/t/${t.id}`;
  const standings = dctx.current ? `/${t.slug}/divisions/${dctx.current.id}` : `/${t.slug}`;
  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-end justify-between gap-x-4">
        <SubNav
          items={[
            { href: `${base}/format`, label: "Format builder" },
            { href: `${base}/pools`, label: "Pools" },
            { href: `${base}/brackets`, label: "Brackets" },
          ]}
        />
        <Button asChild variant="link" size="sm" className="mb-4 h-auto px-0">
          <a href={standings} target="_blank" rel="noopener noreferrer">
            View standings on public site <ExternalLink />
          </a>
        </Button>
      </div>
      {children}
    </div>
  );
}
