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
  return new URL(process.env.APP_URL || "http://localhost:3000");
}

export const metadata: Metadata = {
  metadataBase: metadataBaseUrl(),
  title: { default: "ShopGrade", template: "%s · ShopGrade" },
  description:
    "ShopGrade demo storefront: browse thousands of products with real brand imagery, clearly simulated INR prices, and a complete bag and checkout flow.",
  applicationName: "ShopGrade",
  keywords: [
    "ShopGrade",
    "online shopping India",
    "INR prices",
    "demo storefront",
    "UPI",
    "Cash on Delivery",
    "shopping assistant",
    "refund policy",
    "return policy",
  ],
  authors: [{ name: "ShopGrade" }],
  creator: "ShopGrade",
  publisher: "ShopGrade",
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 },
  },
  openGraph: {
    title: "ShopGrade",
    description:
      "Browse products with real brand imagery and clearly simulated INR prices in the ShopGrade demo storefront.",
    type: "website",
    siteName: "ShopGrade",
    locale: "en_IN",
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title: "ShopGrade",
    description:
      "Browse products with real brand imagery and clearly simulated INR prices in the ShopGrade demo storefront.",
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
