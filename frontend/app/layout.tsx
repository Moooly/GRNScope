import type { Metadata } from "next";
import "./globals.css";

import SiteHeader from "./_components/SiteHeader";
import SiteFooter from "./_components/SiteFooter";

export const metadata: Metadata = {
  title: "GRNScope | Gene regulatory network analysis",
  description: "Infer, compare, and explore gene regulatory networks from single-cell RNA-seq data. Free and open to all users, with no login.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body style={{ "--grnscope-header-height": "64px" } as React.CSSProperties}>
        <SiteHeader />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
