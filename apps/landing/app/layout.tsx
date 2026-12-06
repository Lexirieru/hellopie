import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "./globals.css";
import { OverlayScrollbar } from "@/components/OverlayScrollbar";
import { PageLoader } from "@/components/PageLoader";
import { SmoothScroll } from "@/components/SmoothScroll";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });

// The link preview (Ancung, 12 Nov): app/opengraph-image.png and twitter-image.png, the hero at
// 1200 x 630, picked up by Next.js; metadataBase makes their URLs absolute.
const DESCRIPTION =
  "An AI helper that pays from an account you own on Base. Every money move asks you first, unless you set a rule, and the contracts it may call are enforced on chain where your Mind can't change them.";

export const metadata: Metadata = {
  metadataBase: new URL("https://hellopie.xyz"),
  title: "HelloPie",
  description: DESCRIPTION,
  openGraph: { type: "website", siteName: "HelloPie", url: "/", title: "HelloPie", description: DESCRIPTION },
  twitter: { card: "summary_large_image", title: "HelloPie", description: DESCRIPTION },
};

// A refresh starts at the hero (Ancung, 12 Nov): no restored scroll and no section hash. Run before
// the page paints, so it never jumps there first.
const TO_TOP = `history.scrollRestoration="manual";if(location.hash)history.replaceState(null,"",location.pathname+location.search);window.scrollTo(0,0);`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={geist.variable}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: TO_TOP }} />
      </head>
      <body>
        <PageLoader />
        <OverlayScrollbar />
        <SmoothScroll />
        {children}
      </body>
    </html>
  );
}
