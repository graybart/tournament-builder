import type { Metadata } from "next";
import { APP_ICON, APP_NAME } from "@/lib/brand";

// Score reporting is an internal tool: the app's name and GT icon in the browser tab.
export const metadata: Metadata = { title: { default: APP_NAME, template: `%s · ${APP_NAME}` }, icons: { icon: APP_ICON }, robots: { index: false } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
