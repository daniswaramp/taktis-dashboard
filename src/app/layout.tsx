import type { Metadata } from "next";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";
import { ToastProvider } from "@/components/ui/Toast";
import "./globals.css";

export const metadata: Metadata = {
  title: "Taktis",
  description: "Private collaborative Taktis workspace",
  // The full wordmark is unreadable at 16px, so the tab icon is the symbol only.
  // Tab strips follow the OS color scheme, so ship a light and a dark variant.
  icons: {
    icon: [
      { url: "/taktis-mark.svg", type: "image/svg+xml", media: "(prefers-color-scheme: light)" },
      { url: "/taktis-mark-dark.svg", type: "image/svg+xml", media: "(prefers-color-scheme: dark)" },
    ],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // suppressHydrationWarning: the boot script adds `dark` to <html> before React hydrates.
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Runs before first paint so the correct theme is applied with no flash. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="bg-bg text-fg antialiased">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
