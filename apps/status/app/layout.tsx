import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });

const DESCRIPTION = "Live status of HelloPie and the services it runs on: NEAR AI Cloud, Base Sepolia RPC, the x402 facilitator, Uniswap quotes and more.";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://hellopie-status.vercel.app"),
  // "Status | HelloPie", like the web app's "Chat | HelloPie" (Ancung, 13 Nov).
  title: "Status | HelloPie",
  description: DESCRIPTION,
  openGraph: { type: "website", siteName: "HelloPie", url: "/", title: "Status | HelloPie", description: DESCRIPTION },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={geist.variable}>
      <body>{children}</body>
    </html>
  );
}
