import type { Metadata } from "next";
import { AboutView } from "@/components/public/MoreView";

export const metadata: Metadata = { title: "About" };

export default function Page() {
  return <AboutView />;
}
