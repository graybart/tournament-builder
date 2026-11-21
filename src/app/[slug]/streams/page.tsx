import type { Metadata } from "next";
import { StreamsView } from "@/components/public/MoreView";

export const metadata: Metadata = { title: "Online streaming" };

export default function Page() {
  return <StreamsView />;
}
