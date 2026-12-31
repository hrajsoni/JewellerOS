import type { Metadata, Viewport } from "next";
import { Inter, Cinzel } from "next/font/google";
import "./globals.css";
import { PwaRegister } from "../components/pwa/PwaRegister";
import { RootProviders } from "../components/providers/RootProviders";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const cinzel = Cinzel({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-brand-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: "JewelBill · Jewellery Intelligence & ERP",
  description:
    "Modern Indian jewellery retail intelligence platform with instant POS billing, Sarafa ledger, HUID inventory, and real-time analytics.",
  manifest: "/manifest.json",
  icons: {
    icon: "/icon.svg",
    apple: "/icon.svg",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "JewelBill",
  },
};

export const viewport: Viewport = {
  themeColor: "#F5F6F7",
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
    <html lang="en" className={`light ${inter.variable} ${cinzel.variable}`} data-theme="light" suppressHydrationWarning>
      <body className="min-h-screen bg-[var(--canvas-bg)] text-[var(--text-primary)] font-sans antialiased">
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var isLanding=window.location.pathname==="/";var t=isLanding?"dark":localStorage.getItem("jewelbill_theme_v1");if(t==="light"||t==="dark"||t==="emerald"||t==="sapphire"){var r=document.documentElement;r.setAttribute("data-theme",t);r.classList.remove("light","dark","emerald","sapphire");r.classList.add(t);if(t!=="light")r.classList.add("dark");}}catch(e){}})();`,
          }}
        />
        <PwaRegister />
        <RootProviders>{children}</RootProviders>
      </body>
    </html>
  );
}
