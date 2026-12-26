import { StaticSearch } from "@root/components/static-search";
import { RootProvider } from "fumadocs-ui/provider/next";
import { Inter, JetBrains_Mono } from "next/font/google";
// Types
import type { ReactNode } from "react";
// Styles
import "./global.css";
export { siteMetadata as metadata } from "@root/lib/metadata";

const inter = Inter({
  subsets: ["latin"],
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
});

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.className} ${mono.variable}`} suppressHydrationWarning>
      <body className="flex flex-col min-h-screen">
        <RootProvider
          search={{ SearchDialog: StaticSearch, preload: false }}
          theme={{
            enableColorScheme: true,
            enabled: true,
            enableSystem: true,
            defaultTheme: "light",
          }}
        >
          {children}
        </RootProvider>
      </body>
    </html>
  );
}
