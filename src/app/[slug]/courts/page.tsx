import type { Metadata } from "next";
import { CourtsView } from "@/components/public/CourtsView";

export const metadata: Metadata = { title: "Courts" };

export default function Page() {
  return <CourtsView />;
}
