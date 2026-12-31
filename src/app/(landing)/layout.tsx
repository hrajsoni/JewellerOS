import React from "react";
import type { Viewport } from "next";

export const viewport: Viewport = {
  themeColor: "#0B0B0C",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
};

export default function LandingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <script
        dangerouslySetInnerHTML={{
          __html:
            'document.documentElement.dataset.theme="dark";document.documentElement.classList.add("dark");',
        }}
      />
      <div
        data-theme="dark"
        data-landing="true"
        className="dark min-h-screen bg-[#0B0B0C] text-[#F4E9D8]"
      >
        {children}
      </div>
    </>
  );
}
