import type { Metadata } from "next";
import { Doodles } from "@/components/doodles";
import { SiteHeader } from "@/components/header";
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "Микроволнивка — CFU-Board",
  description: "Социальная сеть CFU-Board",
  icons: [{ url: "/images/favicon.jpg", type: "image/jpeg" }],
};

const themeScript = `(function(){try{var t=localStorage.getItem("cfu_theme");document.documentElement.dataset.theme=t==="light"?"light":"dark";}catch(e){document.documentElement.dataset.theme="dark"}})();`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ru" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <Providers>
          <Doodles />
          <SiteHeader />
          <div className="layout-content">{children}</div>
        </Providers>
      </body>
    </html>
  );
}
