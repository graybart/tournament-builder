import type { Metadata } from "next";
import { PoolsView } from "@/components/public/PoolsView";

export const metadata: Metadata = { title: "Pools" };

export default function Page() {
  return <PoolsView />;
}
