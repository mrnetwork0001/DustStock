import type { Metadata, Viewport } from "next";
import "./globals.css";
import { WalletProvider } from "@/components/WalletProvider";

function getAppUrl(): URL {
  const candidates = [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`,
    process.env.VERCEL_URL && `https://${process.env.VERCEL_URL}`,
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      return new URL(candidate);
    } catch {
      // try the next one
    }
  }
  return new URL("http://localhost:3000");
}

const TITLE = "DustStock: turn forgotten Solana dust into stocks and gold";
const DESCRIPTION =
  "Find the small leftover tokens sitting in your Solana wallet and turn them into tokenized S&P 500, Nvidia, Apple, Tesla or gold in a few clicks. Open 24/7, even when Wall Street is closed.";

export const metadata: Metadata = {
  metadataBase: getAppUrl(),
  title: {
    default: TITLE,
    template: "%s | DustStock",
  },
  description: DESCRIPTION,
  applicationName: "DustStock",
  keywords: ["Solana", "tokenized stocks", "xStocks", "dust", "Blinks", "CoinGecko API", "Jupiter"],
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/icon-512.png", type: "image/png", sizes: "512x512" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
  openGraph: {
    type: "website",
    siteName: "DustStock",
    title: TITLE,
    description: DESCRIPTION,
    url: "/",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "DustStock" }],
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
    images: ["/og-image.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#09090b",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-zinc-50 text-zinc-950">
        <WalletProvider>{children}</WalletProvider>
      </body>
    </html>
  );
}
