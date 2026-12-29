import type { Metadata, Viewport } from "next";
import { DM_Sans, Figtree } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/providers";

const dmSans = DM_Sans({
  subsets: ["latin"],
  variable: "--font-dm-sans",
  display: "swap",
});

const figtree = Figtree({
  subsets: ["latin"],
  variable: "--font-figtree",
  display: "swap",
});

function metadataBaseUrl(): URL {
  try {
    return new URL(process.env.APP_URL || "http://localhost:3000");
  } catch {
    return new URL("http://localhost:3000");
  }
}

export const metadata: Metadata = {
  metadataBase: metadataBaseUrl(),
  title: {
    default: "shopGrade — Everyday goods, graded better",
    template: "%s · shopGrade",
  },
  description:
    "Shop 12,000+ carefully graded everyday products with fast delivery, transparent pricing, and verified sellers.",
  applicationName: "shopGrade",
  robots: { index: true, follow: true },
  openGraph: {
    title: "shopGrade — Everyday goods, graded better",
    description:
      "Shop 12,000+ carefully graded everyday products with fast delivery, transparent pricing, and verified sellers.",
    type: "website",
    siteName: "shopGrade",
  },
  twitter: {
    card: "summary_large_image",
    title: "shopGrade — Everyday goods, graded better",
    description:
      "Shop 12,000+ carefully graded everyday products with fast delivery, transparent pricing, and verified sellers.",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0f3d2e",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${dmSans.variable} ${figtree.variable}`}>
      <body className="min-h-screen bg-cream font-sans text-ink antialiased">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-full focus:bg-forest focus:px-5 focus:py-3 focus:text-sm focus:font-semibold focus:text-white"
        >
          Skip to content
        </a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
