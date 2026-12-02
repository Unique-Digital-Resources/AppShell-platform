import type { Metadata } from "next";
import "./globals.css";

/**
 * Website root layout — minimal host.
 *
 * This project implements the cross-platform application architecture described
 * in /docs. The Next.js route below is only a thin mount host: all real UI is
 * vanilla TypeScript (no frontend component framework), assembled by
 * `targets/web` (application composition for the web deployment profile).
 */

export const metadata: Metadata = {
  title: "AppShell — Modular Cross-Platform Application",
  description:
    "Website for a modular cross-platform application: reusable App Engine, Domain Foundation and UI foundations, one application core, many delivery platforms. Open the app from the home page.",
  keywords: ["AppShell", "cross-platform", "docking", "app engine", "domain foundation"],
  icons: {
    icon: "https://z-cdn.chatglm.cn/z-ai/static/logo.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
