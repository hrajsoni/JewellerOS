import type { Metadata, Viewport } from "next";
import "./globals.css";
import { PwaRegister } from "../components/pwa/PwaRegister";

export const metadata: Metadata = {
  title: "JewelleryOS · Liquid Glass Jewellery Management SaaS",
  description:
    "Next-generation Indian jewellery retail operating system with obsidian glass interface, instant counter pricing engine, and verified financial billing.",
  manifest: "/manifest.json",
  icons: {
    icon: "/icon.svg",
    apple: "/icon.svg",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "JewelleryOS",
  },
};

export const viewport: Viewport = {
  themeColor: "#F5F3EE",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="light" data-theme="light" suppressHydrationWarning>
      <body className="min-h-screen bg-[var(--canvas-bg)] text-[var(--text-primary)] antialiased">
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
