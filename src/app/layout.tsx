import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";

export const metadata: Metadata = {
  title: { default: "Tournaments", template: "%s" },
  // Public pages without a tournament of their own (the tournament list): the live tournament's icon.
  icons: { icon: "/favicon.ico" },
  description: "Live schedules, standings, and brackets.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#051E39" },
    { media: "(prefers-color-scheme: dark)", color: "#030B15" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh">
        {children}
        <Toaster position="top-center" richColors closeButton />
      </body>
    </html>
  );
}
