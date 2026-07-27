import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "LIR Set Planner",
  description: "Build a clash-free route through Let It Roll 2026.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full scroll-smooth antialiased">
      <body className="min-h-full bg-[#090a08] text-zinc-100">{children}</body>
    </html>
  );
}
