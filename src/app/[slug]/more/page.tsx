import type { Metadata } from "next";
import { MoreView } from "@/components/public/MoreView";

export const metadata: Metadata = { title: "More" };

export default function Page() {
  return <MoreView />;
}
