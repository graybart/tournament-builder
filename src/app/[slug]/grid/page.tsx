import type { Metadata } from "next";
import { GridView } from "@/components/public/CourtsView";

export const metadata: Metadata = { title: "Court grid" };

export default function Page() {
  return <GridView />;
}
