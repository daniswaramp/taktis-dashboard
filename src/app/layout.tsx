import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Taktis",
  description: "Private collaborative Taktis workspace",
  icons: {
    icon: "/taktis-logo.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="bg-bg text-fg antialiased">{children}</body>
    </html>
  );
}
