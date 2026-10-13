import type { Metadata } from "next";
import { BracketsView } from "@/components/public/BracketsView";

export const metadata: Metadata = { title: "Brackets" };

export default function Page() {
  return <BracketsView />;
}
