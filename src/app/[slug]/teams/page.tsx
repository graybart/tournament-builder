import type { Metadata } from "next";
import { TeamsView } from "@/components/public/TeamsView";

export const metadata: Metadata = { title: "Find my team" };

export default function Page() {
  return <TeamsView />;
}
